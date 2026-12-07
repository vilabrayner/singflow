package br.tec.flowave.singflow.requests;
import java.util.UUID;
public record RequestMusicSelected(UUID session,String owner,UUID participant,UUID request,UUID song,long settingsVersion) {}
