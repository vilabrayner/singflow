package br.tec.flowave.singflow.audience;

import br.tec.flowave.singflow.catalog.CatalogService;
import br.tec.flowave.singflow.catalog.MusicKey;
import br.tec.flowave.singflow.requests.AssistedRequests;
import br.tec.flowave.singflow.requests.RequestMusicSelected;
import java.time.Instant;
import java.util.*;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ParticipantMusicLibrary {
  public record State(UUID id,boolean favorite,Integer preferredSemitones,String keyLabel,boolean keyNeedsReview,long version) {}
  public record Song(UUID id,String title,String artist,String originalKey,String source,boolean favorite,Integer preferredSemitones,String keyLabel,boolean keyNeedsReview,long preferenceVersion,long performedCount,Instant lastPerformedAt,String lastPerformedKey) {}
  public record History(UUID id,UUID songId,String title,String artist,String originalKey,String sessionName,String status,Instant occurredAt,int semitones,String keyLabel,String performedKey,Integer performedSemitones) {}
  public record Page<T>(List<T> items,long total,int page,int size) {}
  private final JdbcClient jdbc;
  private final AudienceAccounts accounts;
  private final CatalogService catalog;
  private final AssistedRequests requests;
  public ParticipantMusicLibrary(JdbcClient jdbc,AudienceAccounts accounts,CatalogService catalog,AssistedRequests requests){this.jdbc=jdbc;this.accounts=accounts;this.catalog=catalog;this.requests=requests;}
  private UUID account(String actor){return accounts.profile(actor).id();}
  private UUID song(UUID id){
    return jdbc.sql("SELECT id FROM singflow.catalog_songs WHERE id=singflow.catalog_root(?) AND deleted_at IS NULL AND status NOT IN ('REJECTED','MERGED')").param(id).query(UUID.class).optional().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Música indisponível."));
  }
  private State read(UUID account,UUID song){
    return jdbc.sql("SELECT s.id,p.favorite,p.semitones,p.original_key_at_save,p.version,s.original_key FROM singflow.catalog_songs s LEFT JOIN singflow.participant_song_preferences p ON p.song_id=s.id AND p.account_id=? WHERE s.id=?")
      .params(account,song).query((rs,n)->{
        Integer semitones=rs.getObject("semitones",Integer.class);
        boolean stale=semitones!=null&&!Objects.equals(rs.getString("original_key_at_save"),rs.getString("original_key"));
        return new State(song,rs.getBoolean("favorite"),semitones,semitones==null?null:MusicKey.label(rs.getString("original_key_at_save"),semitones),stale,rs.getLong("version"));
      }).single();
  }
  @Transactional
  public List<State> states(String actor,List<UUID> ids){
    UUID account=account(actor);
    if(ids==null||ids.size()>20)throw bad("Consulte até 20 músicas por vez.");
    if(ids.isEmpty())return List.of();
    var unique=ids.stream().distinct().toList();
    String placeholders=String.join(",",Collections.nCopies(unique.size(),"singflow.catalog_root(?)"));
    var params=new ArrayList<Object>();params.add(account);params.addAll(unique);
    return jdbc.sql("SELECT s.id,p.favorite,p.semitones,p.original_key_at_save,p.version,s.original_key FROM singflow.catalog_songs s LEFT JOIN singflow.participant_song_preferences p ON p.song_id=s.id AND p.account_id=? WHERE s.deleted_at IS NULL AND s.status NOT IN ('REJECTED','MERGED') AND s.id IN ("+placeholders+")")
      .params(params.toArray()).query((rs,n)->{
        Integer semitones=rs.getObject("semitones",Integer.class);
        return new State(rs.getObject("id",UUID.class),rs.getBoolean("favorite"),semitones,semitones==null?null:MusicKey.label(rs.getString("original_key_at_save"),semitones),semitones!=null&&!Objects.equals(rs.getString("original_key_at_save"),rs.getString("original_key")),rs.getLong("version"));
      }).list();
  }
  private void prepare(UUID account,UUID song){
    jdbc.sql("INSERT INTO singflow.participant_song_preferences(account_id,song_id) VALUES(?,?) ON CONFLICT DO NOTHING").params(account,song).update();
    jdbc.sql("SELECT version FROM singflow.participant_song_preferences WHERE account_id=? AND song_id=? FOR UPDATE").params(account,song).query(Long.class).single();
  }
  @Transactional
  public State favorite(String actor,UUID id,boolean favorite,long version){
    catalog.lockReferences();UUID account=account(actor),song=song(id);prepare(account,song);var current=read(account,song);
    if(current.version()!=version){if(current.version()==version+1&&current.favorite()==favorite)return current;throw conflict();}
    if(current.favorite()==favorite)return current;
    jdbc.sql("UPDATE singflow.participant_song_preferences SET favorite=?,version=version+1,updated_at=clock_timestamp() WHERE account_id=? AND song_id=?").params(favorite,account,song).update();
    return read(account,song);
  }
  @Transactional
  public State key(String actor,UUID id,Integer semitones,long version){
    if(semitones!=null&&(semitones < -24||semitones>24))throw bad("Use de -24 a +24 semitons.");
    catalog.lockReferences();UUID account=account(actor),song=song(id);prepare(account,song);var current=read(account,song);
    if(current.version()!=version){if(current.version()==version+1&&Objects.equals(current.preferredSemitones(),semitones)&&!current.keyNeedsReview())return current;throw conflict();}
    if(Objects.equals(current.preferredSemitones(),semitones)&&!current.keyNeedsReview())return current;
    jdbc.sql("UPDATE singflow.participant_song_preferences SET semitones=?,original_key_at_save=(SELECT original_key FROM singflow.catalog_songs WHERE id=?),version=version+1,updated_at=clock_timestamp() WHERE account_id=? AND song_id=?")
      .params(semitones,song,account,song).update();
    return read(account,song);
  }
  @Transactional(propagation=Propagation.MANDATORY)
  public void remember(String actor,UUID session,UUID participant,UUID song,int semitones,Long version){
    UUID account=account(actor);
    boolean linked=jdbc.sql("SELECT EXISTS(SELECT 1 FROM singflow.participant_account_links WHERE session_id=? AND participant_id=? AND account_id=?)").params(session,participant,account).query(Boolean.class).single();
    if(!linked)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Vincule esta participação à sua conta para lembrar o tom.");
    if(version==null)throw bad("Atualize a preferência de tom antes de salvar.");
    key(actor,song,semitones,version);
  }
  @EventListener
  @Transactional(propagation=Propagation.MANDATORY)
  public void selected(RequestMusicSelected event){
    var preference=jdbc.sql("SELECT p.semitones FROM singflow.participant_song_preferences p JOIN singflow.participant_account_links l ON l.account_id=p.account_id JOIN singflow.catalog_songs s ON s.id=p.song_id JOIN singflow.host_accounts a ON a.account_id=p.account_id AND a.email_verified AND a.status='APPROVED' WHERE l.session_id=? AND l.participant_id=? AND p.song_id=? AND p.semitones IS NOT NULL AND p.original_key_at_save IS NOT DISTINCT FROM s.original_key")
      .params(event.session(),event.participant(),event.song()).query(Integer.class).optional();
    preference.ifPresent(value->requests.configureSelf(event.session(),event.owner(),event.participant(),event.request(),event.settingsVersion(),event.song(),value));
  }
  private void filters(String search,int page){if(search==null||search.length()>160||page<0||page>100000)throw bad("Filtro inválido.");}
  @Transactional
  public Page<Song> songs(String actor,String kind,String search,int page){
    filters(search,page);if(!Set.of("favorites","most-sung").contains(kind))throw bad("Lista inválida.");
    UUID account=account(actor);String where=kind.equals("favorites")?"coalesce(p.favorite,false)":"coalesce(h.performed_count,0)>0";
    String from="""
      FROM singflow.catalog_songs s
      LEFT JOIN singflow.participant_song_preferences p ON p.song_id=s.id AND p.account_id=:account
      LEFT JOIN LATERAL (SELECT count(*) AS performed_count,max(c.resolved_at) AS last_at,(array_agg(c.performed_key ORDER BY c.resolved_at DESC,c.id DESC))[1] AS last_key
        FROM singflow.stage_calls c JOIN singflow.participant_account_links l ON l.session_id=c.session_id AND l.participant_id=c.participant_id
        WHERE l.account_id=:account AND c.catalog_song_id=s.id AND c.status='COMPLETED') h ON true
      WHERE s.deleted_at IS NULL AND s.status NOT IN ('MERGED','REJECTED') AND
      """+where+" AND (position(lower(:q) in lower(s.title))>0 OR position(lower(:q) in lower(s.artist))>0) ";
    String order=kind.equals("favorites")?"lower(s.title),lower(s.artist),s.id":"h.performed_count DESC,h.last_at DESC,lower(s.title),s.id";
    var rows=jdbc.sql("SELECT s.id,s.title,s.artist,s.original_key,p.favorite,p.semitones,p.original_key_at_save,coalesce(p.version,0) AS preference_version,coalesce(h.performed_count,0) AS performed_count,h.last_at,h.last_key "+from+" ORDER BY "+order+" LIMIT 10 OFFSET :offset")
      .param("account",account).param("q",search.trim()).param("offset",page*10).query((rs,n)->{
        Integer semitones=rs.getObject("semitones",Integer.class);var last=rs.getTimestamp("last_at");
        return new Song(rs.getObject("id",UUID.class),rs.getString("title"),rs.getString("artist"),rs.getString("original_key"),"SINGFLOW",rs.getBoolean("favorite"),semitones,semitones==null?null:MusicKey.label(rs.getString("original_key_at_save"),semitones),semitones!=null&&!Objects.equals(rs.getString("original_key_at_save"),rs.getString("original_key")),rs.getLong("preference_version"),rs.getLong("performed_count"),last==null?null:last.toInstant(),rs.getString("last_key"));
      }).list();
    long total=jdbc.sql("SELECT count(*) "+from).param("account",account).param("q",search.trim()).query(Long.class).single();
    return new Page<>(rows,total,page,10);
  }
  @Transactional
  public Page<History> history(String actor,String search,int page){
    filters(search,page);UUID account=account(actor);
    String from=" FROM singflow.stage_calls c JOIN singflow.participant_account_links l ON l.session_id=c.session_id AND l.participant_id=c.participant_id JOIN singflow.sessions e ON e.id=c.session_id JOIN singflow.catalog_songs s ON s.id=c.catalog_song_id WHERE l.account_id=:account AND c.status<>'CALLED' AND (position(lower(:q) in lower(s.title))>0 OR position(lower(:q) in lower(s.artist))>0 OR position(lower(:q) in lower(e.name))>0) ";
    var items=jdbc.sql("SELECT c.*,s.title,s.artist,s.original_key,e.name AS session_name "+from+" ORDER BY c.resolved_at DESC,c.id DESC LIMIT 10 OFFSET :offset")
      .param("account",account).param("q",search.trim()).param("offset",page*10).query((rs,n)->new History(rs.getObject("id",UUID.class),rs.getObject("catalog_song_id",UUID.class),rs.getString("title"),rs.getString("artist"),rs.getString("original_key"),rs.getString("session_name"),rs.getString("status"),rs.getTimestamp("resolved_at").toInstant(),rs.getInt("semitones"),MusicKey.label(rs.getString("original_key"),rs.getInt("semitones")),rs.getString("performed_key"),offset(rs.getString("original_key"),rs.getString("performed_key")))).list();
    long total=jdbc.sql("SELECT count(*) "+from).param("account",account).param("q",search.trim()).query(Long.class).single();return new Page<>(items,total,page,10);
  }
  static Integer offset(String original,String performed){
    if(original==null||performed==null||original.endsWith("m")!=performed.endsWith("m"))return null;
    for(int step=-5;step<=6;step++)if(pitch(MusicKey.label(original,step).replace(" (Original)","")).equals(pitch(performed)))return step;
    return null;
  }
  private static String pitch(String key){return key.replace("Db","C#").replace("Eb","D#").replace("Gb","F#").replace("Ab","G#").replace("Bb","A#").replace("Cb","B").replace("Fb","E").replace("B#","C").replace("E#","F");}
  private ResponseStatusException bad(String message){return new ResponseStatusException(HttpStatus.BAD_REQUEST,message);}
  private ResponseStatusException conflict(){return new ResponseStatusException(HttpStatus.CONFLICT,"Sua preferência mudou. Atualize antes de tentar novamente.");}
}
