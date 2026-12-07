import { ParticipantLibrary } from '../../features/participation/participant-library';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import {
  computed,
  effect,
  untracked,
  Component,
  ElementRef,
  OnInit,
  OnDestroy,
  inject,
  input,
  output,
  signal,
  viewChild,
  TemplateRef,
} from '@angular/core';
import { ScrollAreaModule } from 'primeng/scrollarea';
import { InputTextModule } from 'primeng/inputtext';
import { ButtonModule } from 'primeng/button';
import { ApiClient } from '../../core/http/api-client';

export interface PickedSong {
  id?: string;
  performedCount?: number;
  favorite?: boolean;
  preferenceVersion?: number;
  preferredSemitones?: number | null;
  keyLabel?: string | null;
  keyNeedsReview?: boolean;
  title: string;
  artist: string;
  source?: string;
  selectionToken?: string | null;
}
@Component({
  selector: 'app-catalog-song-picker',
  imports: [RouterLink, InputTextModule, NgTemplateOutlet, ScrollAreaModule, ButtonModule],
  host: { '[class.picker-scroll-results]': 'scrollResults()' },
  template: `
    <ng-template #searchField>
      <div class="picker-search">
        <div class="picker-search-control">
          <input
            #queryInput
            [id]="
              collection() === 'catalog'
                ? 'participant-catalog-search'
                : 'participant-' + collection() + '-search'
            "
            [attr.aria-label]="
              collection() === 'favorites'
                ? 'Buscar nas favoritas'
                : collection() === 'most-sung'
                  ? 'Buscar nas mais cantadas'
                  : 'Buscar música ou artista'
            "
            pInputText
            [value]="query()"
            (input)="search($any($event.target).value)"
            placeholder="Digite a música para buscar"
            maxlength="160"
            [readOnly]="disabled()"
          />
          @if (query().length) {
            <button
              type="button"
              class="picker-clear-search"
              aria-label="Limpar busca"
              title="Limpar busca"
              [disabled]="disabled()"
              (pointerdown)="$event.preventDefault()"
              (click)="clearSearch()"
            >
              <i class="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
          }
        </div>
      </div>
      <p class="picker-hint" role="status" aria-live="polite">
        {{ loading() ? '' : message() }}
      </p>
    </ng-template>
    @if (!externalSearch()) {
      <ng-container [ngTemplateOutlet]="searchField" />
    }
    <ng-template #resultsContent>
      @if (collection() !== 'catalog' && library?.checked() && !library!.available()) {
        <div class="picker-manual">
          <p>Entre na sua conta para acessar suas músicas.</p>
          <a class="sf-button sf-outline sf-full" routerLink="/minha-conta">Minha conta</a>
        </div>
      }
      <ul class="picker-list" aria-label="Resultados de músicas" [attr.aria-busy]="loading()">
        @for (song of songs(); track $index) {
          <li [class.picker-already-added]="isAdded(song)">
            <div>
              <strong>{{ song.title }}</strong
              ><span>{{ song.artist || 'Artista não informado' }}</span
              ><small>{{
                collection() === 'most-sung'
                  ? song.performedCount + ' apresentações'
                  : song.source === 'LASTFM'
                    ? 'Internet'
                    : 'Catálogo'
              }}</small>
              @if (
                song.id &&
                library?.states()?.[song.id]?.preferredSemitones !== null &&
                library?.states()?.[song.id]?.keyLabel
              ) {
                <small
                  >Tom salvo: {{ library!.states()[song.id].keyLabel
                  }}{{
                    library!.states()[song.id].keyNeedsReview ? ' — confira o tom original' : ''
                  }}</small
                >
              }
            </div>
            <div class="picker-actions">
              @if (library?.available() && song.id) {
                <button
                  type="button"
                  class="sf-icon-button"
                  [attr.aria-label]="
                    (library!.states()[song.id]?.favorite ? 'Remover favorita ' : 'Favoritar ') +
                    song.title
                  "
                  [attr.aria-pressed]="!!library!.states()[song.id]?.favorite"
                  [disabled]="
                    disabled() ||
                    !library!.states()[song.id] ||
                    library!.busyIds().includes(song.id)
                  "
                  (click)="toggleFavorite(song)"
                >
                  <i
                    [class]="
                      library!.states()[song.id]?.favorite
                        ? 'fa-solid fa-star'
                        : 'fa-regular fa-star'
                    "
                    aria-hidden="true"
                  ></i>
                </button>
              }
              @if (selectable() && isAdded(song)) {
                <span
                  class="picker-added-check"
                  role="img"
                  [attr.aria-label]="
                    'Já adicionada: ' +
                    song.title +
                    ' — ' +
                    (song.artist || 'Artista não informado')
                  "
                  title="Música já adicionada aos seus pedidos"
                  ><i class="fa-solid fa-check" aria-hidden="true"></i
                ></span>
              } @else if (selectable()) {
                <button
                  type="button"
                  class="sf-button sf-primary picker-add"
                  [attr.aria-label]="
                    actionLabel() +
                    ' ' +
                    song.title +
                    ' — ' +
                    (song.artist || 'Artista não informado')
                  "
                  [attr.title]="actionLabel() + ' música'"
                  [disabled]="disabled() || loading()"
                  (click)="choose(song)"
                >
                  <i [class]="actionIcon()" aria-hidden="true"></i>
                </button>
              }
            </div>
          </li>
        }
      </ul>
      @if (incremental() && hasMore()) {
        <button
          type="button"
          pButton
          severity="secondary"
          class="sf-button sf-full"
          [disabled]="loading() || disabled()"
          (click)="loadMore()"
        >
          Carregar mais
        </button>
      }
      @if (
        collection() === 'catalog' &&
        incremental() &&
        catalogLoaded() &&
        !query().trim() &&
        !loading() &&
        !hasMore()
      ) {
        <button
          type="button"
          class="sf-button sf-text sf-full picker-end-hint"
          [disabled]="disabled()"
          (click)="focusSearch()"
        >
          Para mais músicas use a busca <i class="fa-solid fa-arrow-turn-up" aria-hidden="true"></i>
        </button>
      }
      @if (!incremental() && !query().trim() && total() > 20) {
        <div class="picker-pagination">
          <button
            type="button"
            class="sf-button sf-outline"
            [disabled]="page() === 0 || loading() || disabled()"
            (click)="browse(page() - 1)"
          >
            Anterior</button
          ><span>{{ page() + 1 }}</span
          ><button
            type="button"
            class="sf-button sf-outline"
            [disabled]="(page() + 1) * 20 >= total() || loading() || disabled()"
            (click)="browse(page() + 1)"
          >
            Próxima
          </button>
        </div>
      }

      @if (
        selectable() && collection() === 'catalog' && inlineManual() && query().trim() && !loading()
      ) {
        <section class="picker-manual" aria-label="Adicionar música manualmente">
          @if (!manualExpanded()) {
            <button
              type="button"
              class="sf-button sf-text sf-full"
              [disabled]="disabled()"
              (click)="manualExpanded.set(true)"
            >
              Adicionar “{{ query().trim() }}” manualmente
            </button>
          } @else {
            <strong>{{ query().trim() }}</strong>
            <label
              >Artista (opcional)<input
                pInputText
                maxlength="160"
                [value]="manualArtist()"
                [readOnly]="disabled()"
                (input)="manualArtist.set($any($event.target).value)"
            /></label>
            <button
              type="button"
              class="sf-button sf-primary sf-full"
              [disabled]="
                disabled() || isAdded({ title: query().trim(), artist: manualArtist().trim() })
              "
              (click)="chooseManual()"
            >
              {{ actionLabel() === 'Trocar por' ? 'Trocar música' : 'Adicionar música' }}
            </button>
          }
        </section>
      }
    </ng-template>
    @if (scrollResults()) {
      <p-scrollarea variant="scroll" class="picker-scrollarea">
        <p-scrollarea-viewport class="picker-results" role="region" aria-label="Lista de músicas">
          <p-scrollarea-content class="picker-content"
            ><ng-container [ngTemplateOutlet]="resultsContent"
          /></p-scrollarea-content>
        </p-scrollarea-viewport>
        <p-scrollarea-scrollbar orientation="vertical"
          ><p-scrollarea-handle
        /></p-scrollarea-scrollbar>
      </p-scrollarea>
    } @else {
      <div class="picker-results"><ng-container [ngTemplateOutlet]="resultsContent" /></div>
    }
    @if (selectable() && collection() === 'catalog' && !inlineManual()) {
      <button
        type="button"
        class="sf-button sf-text sf-full"
        [disabled]="disabled()"
        (click)="manual.emit()"
      >
        Não encontrei minha música
      </button>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .picker-results {
      display: contents;
    }
    .picker-end-hint {
      margin: 16px 0 4px;
      color: var(--sf-muted);
      text-align: center;
      font-size: 0.875rem;
    }
    :host.picker-scroll-results {
      display: flex;
      flex-direction: column;
      height: 100%;
      min-height: 0;
    }
    :host.picker-scroll-results .picker-search,
    :host.picker-scroll-results .picker-hint,
    :host.picker-scroll-results > button {
      flex: none;
    }
    :host.picker-scroll-results .picker-results {
      display: block;
      flex: 1;
      min-height: 0;
      overscroll-behavior: contain;
      padding: 0;
      overflow-x: hidden !important;
    }
    .picker-scrollarea {
      flex: 1;
      min-height: 0;
      height: 100%;
      width: 100%;
      border: 0;
      border-radius: 0;
      background: transparent;
    }
    .picker-content {
      min-width: 0 !important;
      width: 100%;
      padding: 0 8px 4px 2px;
    }
    :host.picker-scroll-results .picker-list {
      margin-top: 0;
    }
    .picker-manual {
      margin: 16px 0;
      padding: 12px;
      border: 1px solid var(--sf-border);
      border-radius: 12px;
      background: #fff;
      overflow-wrap: anywhere;
    }
    .picker-manual label {
      display: grid;
      gap: 8px;
      margin: 12px 0;
    }
    .picker-manual input {
      width: 100%;
    }
    .picker-search {
      display: grid;
      gap: 8px;
    }
    .picker-search-control {
      position: relative;
      min-width: 0;
    }
    .picker-search input {
      width: 100%;
      padding-right: 48px;
    }
    .picker-clear-search {
      position: absolute;
      right: 2px;
      top: 50%;
      transform: translateY(-50%);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--sf-muted);
      cursor: pointer;
    }
    .picker-clear-search:hover:not(:disabled) {
      color: var(--sf-purple);
      background: #f0eafb;
    }
    .picker-hint {
      margin: 8px 0 0;
      font-size: 13px;
      color: var(--sf-muted);
    }
    .picker-list {
      list-style: none;
      padding: 0;
      margin: 16px 0;
      display: grid;
      gap: 12px;
    }
    .picker-list li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 12px;
      padding: 16px 12px;
      background: #fff;
      border: 1px solid var(--sf-border);
      border-radius: 12px;
      box-shadow: 0 2px 5px rgb(11 30 63 / 4%);
    }
    .picker-list strong,
    .picker-list span,
    .picker-list small {
      display: block;
      overflow-wrap: anywhere;
    }
    .picker-list small {
      color: var(--sf-purple);
      font-size: 12px;
      margin-top: 4px;
    }
    .picker-actions {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .picker-actions [aria-pressed='true'] {
      color: var(--sf-purple);
    }
    .picker-list button {
      padding: 10px;
      font-size: 13px;
    }
    .picker-list .picker-add {
      width: 48px;
      height: 48px;
      padding: 0;
      flex-shrink: 0;
    }
    .picker-list .picker-add :is(.fa-solid, .fa-regular, .fa-brands) {
      font-size: 18px;
    }
    .picker-list li.picker-already-added {
      background: #f0eaff;
      border-color: #d8c7fa;
      box-shadow: none;
    }
    .picker-list .picker-added-check {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      color: var(--sf-purple);
    }
    .picker-added-check :is(.fa-solid, .fa-regular, .fa-brands) {
      font-size: 22px;
    }
    .picker-list button span {
      display: inline;
    }
    .picker-pagination {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
  `,
})
export class CatalogSongPicker implements OnInit, OnDestroy {
  readonly library = inject(ParticipantLibrary, { optional: true });
  readonly collection = input('catalog');
  readonly active = input(true);
  constructor() {
    let wasActive = false;
    effect(() => {
      const personal = this.collection() !== 'catalog',
        available = this.library?.available(),
        active = this.active();
      if (personal && active && available && !wasActive)
        untracked(() => void this.browsePersonal(0));
      wasActive = !!(personal && active && available);
    });
    effect(() => {
      if (this.collection() === 'catalog' && this.library?.available()) {
        const ids = this.songs().flatMap((song) => (song.id ? [song.id] : []));
        untracked(() => void this.library!.loadStates(ids));
      }
    });
  }
  async toggleFavorite(song: PickedSong) {
    if (!song.id || !this.library) return;
    if (await this.library.favorite(song.id)) {
      if (this.collection() === 'favorites' && !this.library.states()[song.id]?.favorite) {
        this.songs.update((rows) => rows.filter((row) => row.id !== song.id));
        this.total.update((n) => Math.max(0, n - 1));
      }
    }
  }
  private async browsePersonal(page: number, append = false) {
    if (!this.library?.available() || this.destroyed) return;
    const generation = ++this.generation;
    this.loading.set(true);
    try {
      const result = await this.api.get<{ items: PickedSong[]; total: number }>(
        `/participant-account/library?kind=${this.collection()}&q=${encodeURIComponent(this.query().trim())}&page=${page}`,
        { blocking: false },
      );
      if (this.destroyed || generation !== this.generation) return;
      this.library.seed(result.items as (PickedSong & { id: string })[]);
      this.appendUnique(result.items, append);
      this.total.set(result.total);
      this.page.set(page);
      this.hasMore.set((page + 1) * 10 < result.total);
      this.message.set(
        result.total
          ? ''
          : this.collection() === 'favorites'
            ? 'Marque a estrela nas músicas do catálogo para encontrá-las aqui.'
            : 'Suas músicas aparecerão aqui após apresentações concluídas em sessões vinculadas à conta.',
      );
    } catch {
      if (generation === this.generation)
        this.message.set('Não foi possível carregar suas músicas. Tente novamente.');
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }
  readonly selectable = input(true);
  readonly scrollResults = input(false);
  readonly externalSearch = input(false);
  readonly incremental = input(false);
  readonly inlineManual = input(false);
  readonly searchField = viewChild<TemplateRef<unknown>>('searchField');
  readonly manualExpanded = signal(false);
  readonly manualArtist = signal('');
  readonly hasMore = signal(false);
  private nextSource = 'catalog';
  private nextPage = 0;
  chooseManual() {
    this.choose({
      title: this.query().trim(),
      artist: this.manualArtist().trim(),
      source: 'MANUAL',
    });
  }
  loadMore() {
    if (this.loading() || this.disabled() || !this.hasMore()) return;
    if (this.collection() !== 'catalog') {
      void this.browsePersonal(this.page() + 1, true);
      return;
    }
    if (this.query().trim()) void this.lookupPage(this.query().trim(), true);
    else void this.browse(this.page() + 1, true, false);
  }
  private appendUnique(incoming: PickedSong[], append: boolean) {
    const unique = new Map<string, PickedSong>();
    for (const song of [...(append ? this.songs() : []), ...incoming]) {
      const key = this.songKey(song);
      if (!unique.has(key)) unique.set(key, song);
    }
    this.songs.set([...unique.values()]);
  }
  readonly disabled = input(false);
  readonly actionIcon = input('fa-solid fa-plus');
  readonly actionLabel = input('Adicionar');
  readonly addedSongs = input<ReadonlyArray<{ title: string; artist: string | null }>>([]);
  private songKey(song: { title: string; artist: string | null }) {
    const normalize = (value: string | null) =>
      (value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');
    return JSON.stringify([normalize(song.title), normalize(song.artist)]);
  }
  isAdded(song: PickedSong) {
    return this.addedSongs().some((added) => this.songKey(added) === this.songKey(song));
  }
  choose(song: PickedSong) {
    if (this.selectable() && !this.disabled() && !this.loading() && !this.isAdded(song))
      this.picked.emit(song);
  }
  readonly picked = output<PickedSong>();
  readonly manual = output<void>();
  private readonly api = inject(ApiClient);
  private readonly queryInput = viewChild<ElementRef<HTMLInputElement>>('queryInput');
  focusSearch() {
    // Keep this synchronous with the user's tap so iOS can open the keyboard.
    if (!this.disabled()) this.queryInput()?.nativeElement.focus({ preventScroll: true });
  }
  clearSearch() {
    if (this.disabled()) return;
    this.search('');
    this.focusSearch();
  }
  readonly query = signal('');
  readonly songs = signal<PickedSong[]>([]);
  readonly loading = signal(false);
  readonly message = signal('Escolha uma música do catálogo.');
  readonly total = signal(0);
  readonly catalogLoaded = signal(false);
  readonly page = signal(0);
  private generation = 0;
  private destroyed = false;
  private timer?: ReturnType<typeof setTimeout>;
  ngOnInit() {
    if (this.collection() === 'catalog') void this.browse(0);
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.generation++;
    clearTimeout(this.timer);
  }
  search(value: string) {
    clearTimeout(this.timer);
    this.generation++;
    this.query.set(value);
    this.hasMore.set(false);
    this.nextSource = 'catalog';
    this.nextPage = 0;
    this.manualExpanded.set(false);
    this.manualArtist.set('');
    this.songs.set([]);
    this.loading.set(false);
    const text = value.trim();
    if (this.collection() !== 'catalog') {
      this.timer = setTimeout(() => void this.browsePersonal(0), 300);
      return;
    }
    if (!text) {
      void this.browse(0, false, false);
      return;
    }
    if (text.length < 3) {
      this.message.set('Digite pelo menos 3 caracteres para buscar.');
      return;
    }
    this.timer = setTimeout(() => void this.lookup(text), 400);
  }
  async browse(page: number, append = false, blocking = true) {
    this.catalogLoaded.set(false);
    const generation = ++this.generation;
    this.loading.set(true);
    try {
      const result = await this.api.get<{ items: PickedSong[]; total: number }>(
        `/public/songs/catalog?page=${page}${this.incremental() ? '&size=10' : ''}`,
        { blocking },
      );
      if (this.destroyed || generation !== this.generation) return;
      if (!Array.isArray(result.items)) throw new Error('Unavailable');
      this.appendUnique(
        result.items.map((s) => ({ ...s, source: 'SINGFLOW' })),
        append,
      );
      this.hasMore.set((page + 1) * (this.incremental() ? 10 : 20) < result.total);
      this.total.set(result.total);
      this.catalogLoaded.set(true);
      this.page.set(page);
      this.message.set(
        result.total
          ? 'Escolha uma música ou busque no catálogo e na internet.'
          : 'Busque uma música na internet ou informe o título manualmente.',
      );
    } catch {
      if (!this.destroyed && generation === this.generation)
        this.message.set(
          'Não foi possível carregar o catálogo. Você pode buscar ou informar a música manualmente.',
        );
    } finally {
      if (!this.destroyed && generation === this.generation) this.loading.set(false);
    }
  }
  private async lookupPage(query: string, append = false) {
    const generation = ++this.generation;
    this.loading.set(true);
    try {
      const result = await this.api.get<{
        items: PickedSong[];
        hasMore: boolean;
        nextSource: string;
        nextPage: number;
      }>(
        `/public/songs/search-page?q=${encodeURIComponent(query)}&source=${this.nextSource}&page=${this.nextPage}`,
        { blocking: false },
      );
      if (this.destroyed || generation !== this.generation) return;
      if (
        !Array.isArray(result.items) ||
        typeof result.hasMore !== 'boolean' ||
        !['catalog', 'internet'].includes(result.nextSource) ||
        !Number.isInteger(result.nextPage)
      )
        throw new Error('Unavailable');
      this.appendUnique(result.items.slice(0, 10), append);
      this.hasMore.set(result.hasMore);
      this.nextSource = result.nextSource;
      this.nextPage = result.nextPage;
      this.message.set(
        this.songs().length
          ? 'Escolha uma música ou carregue mais resultados.'
          : 'Nenhuma música encontrada. Você pode adicionar o título digitado.',
      );
    } catch {
      if (!this.destroyed && generation === this.generation)
        this.message.set(
          append
            ? 'Não foi possível carregar mais. Tente novamente; suas músicas continuam na lista.'
            : 'Busca indisponível. Você pode adicionar o título digitado.',
        );
    } finally {
      if (!this.destroyed && generation === this.generation) this.loading.set(false);
    }
  }
  private async lookup(query: string) {
    if (this.incremental()) return this.lookupPage(query);

    const generation = ++this.generation;
    this.loading.set(true);
    try {
      const songs = await this.api.get<PickedSong[]>(
        `/public/songs/search?q=${encodeURIComponent(query)}`,
        { blocking: false },
      );
      if (this.destroyed || generation !== this.generation) return;
      if (!Array.isArray(songs)) throw new Error('Unavailable');
      this.songs.set(songs.slice(0, 10));
      this.message.set(
        songs.length
          ? 'Resultados do catálogo e da internet. Adicione e continue escolhendo.'
          : 'Nenhuma música encontrada. Você pode informar o título manualmente.',
      );
    } catch {
      if (!this.destroyed && generation === this.generation)
        this.message.set('Busca indisponível. Você pode informar a música manualmente.');
    } finally {
      if (!this.destroyed && generation === this.generation) this.loading.set(false);
    }
  }
}
