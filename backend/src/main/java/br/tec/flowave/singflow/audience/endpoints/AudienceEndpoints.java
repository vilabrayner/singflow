package br.tec.flowave.singflow.audience.endpoints;

import br.tec.flowave.singflow.audience.*;
import jakarta.servlet.http.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AudienceEndpoints {
  record Code(@NotBlank @Size(max = 64) String code) {}

  record Rotation(@NotNull UUID operationId) {}

  record Join(
      @NotBlank @Size(max = 64) String code,
      @NotBlank @Size(max = 120) String name,
      @Size(max = 40) String tableLabel,
      @NotBlank @Size(max = 160) String title,
      @Size(max = 160) String artist,
      @Size(max = 36) String selectionToken) {}

  record Song(
      @NotNull UUID operationId,
      @NotBlank @Size(max = 160) String title,
      @Size(max = 160) String artist,
      @Size(max = 36) String selectionToken) {}

  private final AudienceService service;
  private final AudienceLyrics lyrics;
  private final AudienceLimits limits;
  private final boolean secure;
  private final int joins;
  private final int writes;
  private final int reads;

  AudienceEndpoints(
      AudienceService service,
      AudienceLyrics lyrics,
      AudienceLimits limits,
      @Value("${server.servlet.session.cookie.secure:false}") boolean secure,
      @Value("${SINGFLOW_ENTRY_LIMIT_PER_MINUTE:120}") int joins,
      @Value("${SINGFLOW_REQUEST_LIMIT_PER_MINUTE:20}") int writes,
      @Value("${SINGFLOW_READ_LIMIT_PER_MINUTE:120}") int reads) {
    this.service = service;
    this.lyrics = lyrics;
    this.limits = limits;
    this.secure = secure;
    if (joins < 1 || writes < 1 || reads < 1)
      throw new IllegalArgumentException("Limites devem ser positivos.");
    this.joins = joins;
    this.writes = writes;
    this.reads = reads;
  }

  private void rate(String bucket, int max) {
    if (limits.count(bucket) > max) {
      throw new ResponseStatusException(
          HttpStatus.TOO_MANY_REQUESTS, "Muitas tentativas. Aguarde um minuto e tente novamente.") {
        @Override
        public HttpHeaders getHeaders() {
          var headers = new HttpHeaders();
          headers.set(HttpHeaders.RETRY_AFTER, "60");
          return headers;
        }
      };
    }
  }

  private String cookie(HttpServletRequest request) {
    if (request.getCookies() == null) return null;
    return Arrays.stream(request.getCookies())
        .filter(c -> c.getName().equals("SF_PARTICIPANT"))
        .map(Cookie::getValue)
        .findFirst()
        .orElse(null);
  }

  private String credential(UUID session, HttpServletRequest request, boolean write) {
    String token = cookie(request);
    if (token == null || token.length() > 128)
      throw new ResponseStatusException(
          HttpStatus.UNAUTHORIZED, "Abra o link da sessão para participar.");
    rate(
        (write ? "write:" : "read:")
            + session
            + ":"
            + service.credentialKey(
                session, token, write ? request.getHeader("X-SingFlow-Participant") : null),
        write ? writes : reads);
    return token;
  }

  private Duration cookieAge(Instant expiry) {
    // Cookie persistence allows reopening the browser. The server validates the session on every
    // use.
    return expiry == null ? Duration.ofDays(365) : Duration.between(Instant.now(), expiry);
  }

  private String setCookie(UUID session, String token, Duration age) {
    return ResponseCookie.from("SF_PARTICIPANT", token)
        .httpOnly(true)
        .secure(secure)
        .sameSite("Lax")
        .path("/api/participation/" + session)
        .maxAge(age.isNegative() ? Duration.ZERO : age)
        .build()
        .toString();
  }

  @GetMapping("/api/sessions/{session}/entry-link")
  AudienceService.EntryLink entry(@PathVariable UUID session, Principal actor) {
    return service.entryLink(session, actor.getName(), null);
  }

  @PostMapping("/api/sessions/{session}/entry-link/rotate")
  AudienceService.EntryLink rotate(
      @PathVariable UUID session, Principal actor, @Valid @RequestBody Rotation input) {
    return service.entryLink(session, actor.getName(), input.operationId());
  }

  record Claim(@NotBlank @Size(max = 64) String code, UUID replaceParticipantId) {}

  @GetMapping("/api/sessions/{session}/participants/{participant}/mobile-access")
  AudienceService.MobileAccess mobileAccess(
      @PathVariable UUID session, @PathVariable UUID participant, Principal actor) {
    return service.mobileAccess(session, actor.getName(), participant);
  }

  @PostMapping("/api/sessions/{session}/participants/{participant}/mobile-access")
  ResponseEntity<AudienceService.AccessInvite> issueAccess(
      @PathVariable UUID session, @PathVariable UUID participant, Principal actor) {
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(service.issueAccess(session, actor.getName(), participant));
  }

  @PostMapping("/api/participation/{session}/mobile-access/preview")
  ResponseEntity<AudienceService.ClaimInfo> claimInfo(
      @PathVariable UUID session, @Valid @RequestBody Code input, HttpServletRequest request) {
    rateClaim(session, request);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(
            service.claimInfo(
                session, input.code(), cookie(request), request.getSession().getId()));
  }

  @PostMapping("/api/participation/{session}/mobile-access/claim")
  ResponseEntity<Void> claimAccess(
      @PathVariable UUID session, @Valid @RequestBody Claim input, HttpServletRequest request) {
    rateClaim(session, request);
    var prepared =
        service.claimAccess(
            session,
            input.code(),
            cookie(request),
            request.getSession().getId(),
            input.replaceParticipantId());
    return ResponseEntity.noContent()
        .cacheControl(CacheControl.noStore())
        .header(
            HttpHeaders.SET_COOKIE,
            setCookie(session, prepared.token(), cookieAge(prepared.expiresAt())))
        .build();
  }

  private void rateClaim(UUID session, HttpServletRequest request) {
    rate("claim-network:" + session + ":" + request.getRemoteAddr(), joins);
    rate("claim-session:" + session, joins * 3);
  }

  @GetMapping("/api/public/sessions/{session}")
  AudienceService.EntryInfo info(
      @PathVariable UUID session, @RequestParam String code, HttpServletRequest request) {
    rate("entry-read:" + session + ":" + request.getRemoteAddr(), joins * 3);
    return service.info(session, code);
  }

  @PostMapping("/api/participation/{session}/prepare")
  ResponseEntity<Void> prepare(
      @PathVariable UUID session, @Valid @RequestBody Code input, HttpServletRequest request) {
    rate("entry-network:" + session + ":" + request.getRemoteAddr(), joins);
    rate("entry-session:" + session, joins * 3);
    var prepared =
        service.prepare(session, input.code(), cookie(request), request.getSession().getId());
    return ResponseEntity.noContent()
        .header(
            HttpHeaders.SET_COOKIE,
            setCookie(session, prepared.token(), cookieAge(prepared.expiresAt())))
        .build();
  }

  @PostMapping("/api/participation/{session}/join")
  AudienceService.OwnView join(
      @PathVariable UUID session, @Valid @RequestBody Join input, HttpServletRequest request, Principal principal) {
    return service.joinForAccount(
        session,
        credential(session, request, true),
        input.code(),
        input.name(),
        input.tableLabel(),
        input.title(),
        input.artist(),
        input.selectionToken(),principal==null?null:principal.getName());
  }

  @GetMapping("/api/participation/{session}/me")
  ResponseEntity<AudienceService.OwnView> me(
      @PathVariable UUID session, HttpServletRequest request) {
    String token = credential(session, request, false);
    var view = service.me(session, token);
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .header(HttpHeaders.SET_COOKIE, setCookie(session, token, cookieAge(view.expiresAt())))
        .body(view);
  }

  @GetMapping("/api/participation/{session}/calls/{call}/lyrics")
  ResponseEntity<br.tec.flowave.singflow.catalog.LyricsSearch.Result> lyrics(
      @PathVariable UUID session,@PathVariable UUID call,HttpServletRequest request){
    return ResponseEntity.ok().cacheControl(CacheControl.noStore())
        .body(lyrics.get(session,credential(session,request,false),call));
  }

  @PostMapping("/api/participation/{session}/requests")
  AudienceService.OwnView add(
      @PathVariable UUID session, @Valid @RequestBody Song input, HttpServletRequest request) {
    return service.add(
        session,
        credential(session, request, true),
        input.operationId(),
        input.title(),
        input.artist(),
        input.selectionToken());
  }

  record Reorder(
      @NotNull UUID operationId,
      @NotEmpty @Size(max = 100) List<@NotNull UUID> expectedOrder,
      @NotEmpty @Size(max = 100) List<@NotNull UUID> order) {}

  @PostMapping("/api/participation/{session}/requests/reorder")
  AudienceService.OwnView reorder(
      @PathVariable UUID session, @Valid @RequestBody Reorder input, HttpServletRequest request) {
    return service.reorder(
        session,
        credential(session, request, true),
        input.operationId(),
        input.expectedOrder(),
        input.order());
  }

  record EditSong(
      @NotBlank @Size(max = 160) String expectedTitle,
      @Size(max = 160) String expectedArtist,
      @NotBlank @Size(max = 160) String title,
      @Size(max = 160) String artist,
      @Size(max = 36) String selectionToken) {}

  @PostMapping("/api/participation/{session}/requests/{song}/edit")
  AudienceService.OwnView edit(
      @PathVariable UUID session,
      @PathVariable UUID song,
      @Valid @RequestBody EditSong input,
      HttpServletRequest request) {
    return service.edit(
        session,
        credential(session, request, true),
        song,
        input.expectedTitle(),
        input.expectedArtist(),
        input.title(),
        input.artist(),
        input.selectionToken());
  }

  record ConfigureSong(@NotNull @Min(0) Long version,@NotNull UUID catalogSongId,@NotNull @Min(-24) @Max(24) @Digits(integer=2,fraction=0) java.math.BigDecimal semitones,Boolean remember,Long preferenceVersion) {}
  @PostMapping("/api/participation/{session}/requests/{song}/configure")
  AudienceService.OwnView configure(@PathVariable UUID session,@PathVariable UUID song,@Valid @RequestBody ConfigureSong input,HttpServletRequest request,java.security.Principal actor) {
    if(Boolean.TRUE.equals(input.remember())&&actor==null)throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.UNAUTHORIZED,"Entre na sua conta para lembrar o tom.");
    return service.configureAndRemember(session,credential(session,request,true),song,input.version(),input.catalogSongId(),input.semitones().intValueExact(),actor==null?null:actor.getName(),Boolean.TRUE.equals(input.remember()),input.preferenceVersion());
  }

  @PostMapping("/api/participation/{session}/requests/{song}/cancel")
  AudienceService.OwnView cancel(
      @PathVariable UUID session, @PathVariable UUID song, HttpServletRequest request) {
    return service.cancel(session, credential(session, request, true), song);
  }

  @PostMapping("/api/participation/{session}/calls/{call}/accept")
  AudienceService.OwnView accept(
      @PathVariable UUID session, @PathVariable UUID call, HttpServletRequest request) {
    return service.respond(session, credential(session, request, true), call, true);
  }

  @PostMapping("/api/participation/{session}/calls/{call}/skip")
  AudienceService.OwnView skip(
      @PathVariable UUID session, @PathVariable UUID call, HttpServletRequest request) {
    return service.respond(session, credential(session, request, true), call, false);
  }

  @PostMapping("/api/participation/{session}/resume")
  AudienceService.OwnView resume(@PathVariable UUID session, HttpServletRequest request) {
    return service.resume(session, credential(session, request, true));
  }

  @PostMapping("/api/participation/{session}/leave")
  AudienceService.OwnView leave(@PathVariable UUID session, HttpServletRequest request) {
    return service.leave(session, credential(session, request, true));
  }

  @PostMapping("/api/participation/{session}/return")
  AudienceService.OwnView returnToQueue(
      @PathVariable UUID session, @Valid @RequestBody Song input, HttpServletRequest request) {
    return service.returnToQueue(
        session,
        credential(session, request, true),
        input.operationId(),
        input.title(),
        input.artist(),
        input.selectionToken());
  }

  @PostMapping("/api/participation/{session}/forget")
  ResponseEntity<Void> forget(@PathVariable UUID session, HttpServletRequest request) {
    service.forget(session, credential(session, request, true));
    return ResponseEntity.noContent()
        .header(HttpHeaders.SET_COOKIE, setCookie(session, "", Duration.ZERO))
        .build();
  }
}
