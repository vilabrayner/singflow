import { Injectable, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiClient, apiError } from '../../core/http/api-client';
import { Notifications } from '../../shared/notifications';
export interface LibraryState {
  id: string;
  favorite: boolean;
  preferredSemitones: number | null;
  keyLabel: string | null;
  keyNeedsReview: boolean;
  version: number;
}
export interface LibrarySong {
  id: string;
  favorite?: boolean;
  preferenceVersion?: number;
  preferredSemitones?: number | null;
  keyLabel?: string | null;
  keyNeedsReview?: boolean;
}

/** Scoped to the participant page/account; never shares one person's library with another. */
@Injectable()
export class ParticipantLibrary {
  private readonly api = inject(ApiClient);
  private readonly notify = inject(Notifications);
  readonly available = signal(false);
  readonly checked = signal(false);
  readonly linkedSessions = signal<string[]>([]);
  readonly states = signal<Record<string, LibraryState>>({});
  readonly busyIds = signal<string[]>([]);
  private connecting?: Promise<void>;
  private pending = new Set<string>();
  private profileId: string | null = null;
  private generation = 0;
  useProfile(profile: { id: string } | null) {
    const id = profile?.id ?? null;
    if (id !== this.profileId) {
      this.generation++;
      this.profileId = id;
      this.states.set({});
      this.pending.clear();
      this.busyIds.set([]);
      this.linkedSessions.set([]);
    }
    this.available.set(!!id);
    this.checked.set(true);
    if (!profile) this.states.set({});
  }
  connect() {
    return (this.connecting ??= this.api
      .get<{ id: string }>('/participant-account/me', { blocking: false })
      .then(async (profile) => {
        this.useProfile(profile);
        if (this.available()) await this.refreshSessions();
      })
      .catch(() => this.useProfile(null)));
  }
  async refreshSessions() {
    if (!this.available()) return;
    const generation = this.generation;
    try {
      const rows = await this.api.get<{ id: string }[]>('/participant-account/sessions', {
        blocking: false,
      });
      if (generation !== this.generation) return;
      this.linkedSessions.set(rows.map((row) => row.id));
    } catch {
      if (generation !== this.generation) return;
      this.linkedSessions.set([]);
    }
  }
  seed(songs: LibrarySong[]) {
    this.states.update((all) => ({
      ...all,
      ...Object.fromEntries(
        songs.map((song) => [
          song.id,
          {
            id: song.id,
            favorite: !!song.favorite,
            preferredSemitones: song.preferredSemitones ?? null,
            keyLabel: song.keyLabel ?? null,
            keyNeedsReview: !!song.keyNeedsReview,
            version: song.preferenceVersion ?? 0,
          },
        ]),
      ),
    }));
  }
  async loadStates(ids: string[], force = false) {
    if (!this.available()) return;
    const generation = this.generation;
    const requested = [...new Set(ids)].filter(
      (id) => !this.pending.has(id) && (force || !this.states()[id]),
    );
    for (let index = 0; index < requested.length; index += 20) {
      if (generation !== this.generation) return;
      const batch = requested.slice(index, index + 20);
      batch.forEach((id) => this.pending.add(id));
      try {
        const rows = await this.api.post<LibraryState[]>(
          '/participant-account/library/states',
          { ids: batch },
          {},
          { background: true },
        );
        if (generation !== this.generation) return;
        this.states.update((all) => ({
          ...all,
          ...Object.fromEntries(rows.map((row) => [row.id, row])),
        }));
      } catch (error) {
        if (generation !== this.generation) return;
        if (error instanceof HttpErrorResponse && [401, 403].includes(error.status))
          this.useProfile(null);
      } finally {
        if (generation === this.generation) batch.forEach((id) => this.pending.delete(id));
      }
    }
  }
  async favorite(id: string) {
    const current = this.states()[id];
    if (!current || this.busyIds().includes(id)) return false;
    return this.write(id, 'favorite', { favorite: !current.favorite, version: current.version });
  }
  async remember(id: string, semitones: number | null) {
    const generation = this.generation;
    await this.loadStates([id]);
    if (generation !== this.generation) return false;
    const current = this.states()[id];
    if (!current || this.busyIds().includes(id)) return false;
    return this.write(id, 'key', { semitones, version: current.version });
  }
  private async write(id: string, action: string, body: unknown) {
    const generation = this.generation;
    this.busyIds.update((ids) => [...ids, id]);
    try {
      const saved = await this.api.post<LibraryState>(
        `/participant-account/library/songs/${id}/${action}`,
        body,
      );
      if (generation !== this.generation) return false;
      this.states.update((all) => ({ ...all, [id]: saved, [saved.id]: saved }));
      this.notify.success(
        action === 'favorite'
          ? saved.favorite
            ? 'Música favoritada.'
            : 'Música removida das favoritas.'
          : saved.preferredSemitones === null
            ? 'Preferência de tom removida.'
            : 'Tom salvo para as próximas participações.',
      );
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      if (error instanceof HttpErrorResponse && error.status === 409)
        await this.loadStates([id], true);
      if (error instanceof HttpErrorResponse && [401, 403].includes(error.status))
        this.useProfile(null);
      this.notify.error(apiError(error));
      return false;
    } finally {
      if (generation === this.generation)
        this.busyIds.update((ids) => ids.filter((value) => value !== id));
    }
  }
}
