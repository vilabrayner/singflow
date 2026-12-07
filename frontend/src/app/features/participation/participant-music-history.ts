import { Component, inject, OnInit, OnDestroy, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ScrollAreaModule } from 'primeng/scrollarea';
import { ApiClient, apiError } from '../../core/http/api-client';
import { ConfirmationDialog } from '../../shared/components/confirmation-dialog';
import { HistoryItem } from '../../shared/components/history-item';
import { callStatus } from '../stage/stage-api';
import { ParticipantLibrary } from './participant-library';
interface PersonalPerformance {
  id: string;
  songId: string;
  title: string;
  artist: string;
  sessionName: string;
  status: string;
  occurredAt: string;
  keyLabel: string;
  semitones: number;
  performedKey: string | null;
  performedSemitones: number | null;
}

@Component({
  selector: 'app-participant-music-history',
  imports: [DatePipe, ScrollAreaModule, ConfirmationDialog, HistoryItem],
  styles: `
    .music-history-search {
      padding: 16px 20px;
      background: #fff;
      flex: none;
    }
    .music-history-search input {
      width: 100%;
      min-height: 48px;
    }
    .music-history-scroll {
      height: 100%;
      min-height: 0;
      background: var(--sf-page, #f4f6fa);
    }
    .music-history-list {
      padding: 16px;
      display: grid;
      gap: 12px;
    }
    .music-history-meta {
      font-size: 13px;
      color: var(--sf-muted);
    }
    .music-history-search label {
      display: grid;
      gap: 8px;
      font-weight: 700;
    }
  `,
  template: `<app-confirmation-dialog
    title="Meu histórico musical"
    [fullscreen]="true"
    [error]="error()"
    (dismissed)="closed.emit()"
  >
    <div dialog-subheader class="music-history-search">
      <label
        >Buscar no histórico<input
          class="admin-select"
          type="search"
          maxlength="160"
          placeholder="Música, artista ou sessão"
          [value]="query()"
          (input)="search($any($event.target).value)"
      /></label>
    </div>
    <p-scrollarea class="music-history-scroll picker-scrollarea" variant="scroll"
      ><p-scrollarea-viewport role="region" aria-label="Histórico musical entre sessões"
        ><p-scrollarea-content>
          <div class="music-history-list">
            @for (item of rows(); track item.id; let index = $index) {
              <app-history-item
                [title]="item.title"
                [subtitle]="item.artist"
                [status]="status(item.status)"
                [completed]="item.status === 'COMPLETED'"
                [order]="total() - index"
              >
                <p class="music-history-meta">
                  {{ item.sessionName }} · {{ item.occurredAt | date: 'dd/MM/yyyy HH:mm' }}
                </p>
                <p>Tom: {{ item.keyLabel }}</p>
                @if (item.performedKey) {
                  <p>Tom cantado: {{ item.performedKey }}</p>
                }
                @if (
                  item.status === 'COMPLETED' &&
                  (item.performedSemitones !== null || !item.performedKey)
                ) {
                  <button
                    type="button"
                    class="sf-button sf-text"
                    [disabled]="
                      !library.states()[item.songId] || library.busyIds().includes(item.songId)
                    "
                    (click)="remember(item)"
                  >
                    Lembrar este tom
                  </button>
                }
              </app-history-item>
            } @empty {
              @if (!loading()) {
                <p>
                  {{
                    query()
                      ? 'Nenhuma apresentação encontrada.'
                      : 'Suas apresentações de sessões vinculadas à conta aparecerão aqui.'
                  }}
                </p>
              }
            }
            @if (hasMore()) {
              <button
                type="button"
                class="sf-button sf-outline sf-full"
                [disabled]="loading()"
                (click)="load(true)"
              >
                Carregar mais
              </button>
            }
          </div>
        </p-scrollarea-content></p-scrollarea-viewport
      ><p-scrollarea-scrollbar orientation="vertical"
        ><p-scrollarea-handle /></p-scrollarea-scrollbar
    ></p-scrollarea>
    <div dialog-footer class="sf-dialog-actions">
      <button type="button" class="sf-button sf-outline sf-full" (click)="closed.emit()">
        Fechar
      </button>
    </div>
  </app-confirmation-dialog>`,
})
export class ParticipantMusicHistory implements OnInit, OnDestroy {
  readonly closed = output<void>();
  readonly library = inject(ParticipantLibrary);
  private readonly api = inject(ApiClient);
  readonly rows = signal<PersonalPerformance[]>([]);
  readonly total = signal(0);
  readonly hasMore = signal(false);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly query = signal('');
  readonly status = callStatus;
  private page = 0;
  private generation = 0;
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  ngOnInit() {
    void this.load();
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.generation++;
    clearTimeout(this.timer);
  }
  search(value: string) {
    this.query.set(value);
    this.generation++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(), 300);
  }
  async load(append = false) {
    const generation = ++this.generation,
      page = append ? this.page + 1 : 0;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.get<{ items: PersonalPerformance[]; total: number }>(
        `/participant-account/library/history?q=${encodeURIComponent(this.query().trim())}&page=${page}`,
        { blocking: false },
      );
      if (this.destroyed || generation !== this.generation) return;
      this.rows.set(append ? [...this.rows(), ...result.items] : result.items);
      this.total.set(result.total);
      this.hasMore.set((page + 1) * 10 < result.total);
      this.page = page;
      void this.library.loadStates(result.items.map((item) => item.songId));
    } catch (error) {
      if (generation === this.generation) this.error.set(apiError(error));
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }
  remember(item: PersonalPerformance) {
    void this.library.remember(item.songId, item.performedSemitones ?? item.semitones);
  }
}
