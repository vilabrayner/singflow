package br.tec.flowave.singflow.audience;
import static org.assertj.core.api.Assertions.*;
import org.junit.jupiter.api.Test;
class ParticipantMusicLibraryTests {
 @Test void calculatesOnlyCompatibleKnownPerformedKeys(){
   assertThat(ParticipantMusicLibrary.offset("C","D")).isEqualTo(2);
   assertThat(ParticipantMusicLibrary.offset("D","C")).isEqualTo(-2);
   assertThat(ParticipantMusicLibrary.offset("Bm","C#m")).isEqualTo(2);
   assertThat(ParticipantMusicLibrary.offset("C#","Db")).isZero();
   assertThat(ParticipantMusicLibrary.offset(null,"D")).isNull();
   assertThat(ParticipantMusicLibrary.offset("Cm","D")).isNull();
 }
}
