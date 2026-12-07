package br.tec.flowave.singflow.audience.endpoints;
import br.tec.flowave.singflow.audience.ParticipantMusicLibrary;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.security.Principal;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/participant-account/library")
class ParticipantLibraryEndpoints {
  private final ParticipantMusicLibrary library;
  ParticipantLibraryEndpoints(ParticipantMusicLibrary library){this.library=library;}
  record Ids(@NotNull @Size(max=20) List<@NotNull UUID> ids) {}
  record Favorite(@NotNull Boolean favorite,@NotNull @Min(0) Long version) {}
  record Key(@Min(-24) @Max(24) Integer semitones,@NotNull @Min(0) Long version) {}
  @GetMapping ParticipantMusicLibrary.Page<ParticipantMusicLibrary.Song> songs(Principal actor,@RequestParam(defaultValue="favorites") String kind,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="0") int page){return library.songs(actor.getName(),kind,q,page);}
  @PostMapping("/states") List<ParticipantMusicLibrary.State> states(Principal actor,@Valid @RequestBody Ids input){return library.states(actor.getName(),input.ids());}
  @PostMapping("/songs/{song}/favorite") ParticipantMusicLibrary.State favorite(Principal actor,@PathVariable UUID song,@Valid @RequestBody Favorite input){return library.favorite(actor.getName(),song,input.favorite(),input.version());}
  @PostMapping("/songs/{song}/key") ParticipantMusicLibrary.State key(Principal actor,@PathVariable UUID song,@Valid @RequestBody Key input){return library.key(actor.getName(),song,input.semitones(),input.version());}
  @GetMapping("/history") ParticipantMusicLibrary.Page<ParticipantMusicLibrary.History> history(Principal actor,@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="0") int page){return library.history(actor.getName(),q,page);}
}
