// /js/jellyseerr/books.js
// Book/audiobook search/discover/request: a "Discover Books on Seerr" row on
// Jellyfin's native search page (mirrors the movie/show row and music.js's
// own row), a search-row card with hover-to-request, and an author detail
// modal -- all backed by the Seerr books patch (see api.bookSearch/
// fetchBookAuthor/requestBook in api.js, proxied server-side via
// jellyseerr/books/*).
//
// Deliberately built the same way music.js is, for the same reasons (see
// its own header comment): NOT on top of modal.js/item-details.js/the
// discovery sections, which are all structured around a single TMDB
// movie/TV item. This reuses only the shared .je-more-info-modal shell/CSS
// with its own scoped state.
//
// Simpler than music.js in one respect: Open Library search returns a
// direct author name + Open Library id (olid) straight away, with no
// Deezer-style fuzzy "pending" match that needs a separate resolve step
// before it can be requested (see music.js's resolveArtistIfNeeded/
// resolveAlbumIfNeeded) -- Seerr's /api/v1/books/search only searches
// authors, never albums/songs-equivalents, so there's no "full" fan-out
// mode either. A book-level request also has no separate numeric id of its
// own to carry around: Seerr resolves it by authorName + title text (see
// server/routes/books.ts's findMatchingBook), the same way typing into
// Readarr's own "Add Author" search would.
(function(JE) {
    'use strict';

    const STYLE_ID = 'je-books-styles';
    const BOOK_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';

    function t(key, fallback) {
        const translated = typeof JE.t === 'function' ? JE.t(key) : key;
        return translated === key ? fallback : translated;
    }

    // Mirrors music.js's isSafeArtistImageUrl: author.imageUrl is server
    // data (proxied from Open Library's covers store), but it still gets
    // interpolated into a CSS url() below -- reject anything that isn't a
    // plain https URL with no quotes/parens that could break out of that
    // context.
    function isSafeAuthorImageUrl(url) {
        return typeof url === 'string' && /^https:\/\/[^\s"'()]+$/.test(url);
    }

    // The same "POSTER NOT FOUND" placeholder ui-cards.js/music.js fall back
    // to for a movie/show/artist with no art of its own, proxied through
    // the plugin's own CDN cache.
    function noPosterUrl() {
        return JE.cdn?.url?.('ibb', 'fdbkXQdP/jellyseerr-poster-not-found.png') || '';
    }

    function injectStyles() {
        if (document.getElementById(STYLE_ID) || !document.head) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            /* Same .jellyseerr-media-badge chip ui-badges.js puts on movie/show
               posters (addMediaTypeBadge), music.js's own
               .jellyseerr-media-badge-music -- only the colour is books-specific. */
            .jellyseerr-media-badge-books { background-color: #92400e; }

            /* Author modal's "Request" control -- same dropdown pattern as
               music.js's je-music-request-dropdown, once the author has a
               bibliography to pick a single book from. */
            .je-books-request-dropdown { position: relative; display: inline-block; }
            .je-books-request-dropdown-toggle { display: inline-flex; align-items: center; gap: 0.4em; }
            .je-books-dropdown-caret { width: 14px; height: 14px; flex-shrink: 0; transition: transform 0.15s ease; }
            .je-books-request-dropdown[data-open="true"] .je-books-dropdown-caret { transform: rotate(180deg); }
            .je-books-request-dropdown-menu {
                position: absolute; top: calc(100% + 0.4em); left: 0; z-index: 10000;
                width: min(26em, 85vw); max-height: 18em; overflow-y: auto;
                background: #1a1a1a; border: 1px solid rgba(255,255,255,0.12);
                border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.5);
                padding: 0.3em 0;
            }
            .je-books-dropdown-item {
                display: flex; align-items: center; gap: 0.6em; width: 100%;
                padding: 0.5em 0.9em; background: none; border: none; color: #fff;
                text-align: left; font-size: 0.9em; cursor: pointer;
            }
            .je-books-dropdown-item:hover:not(:disabled) { background: rgba(255,255,255,0.08); }
            .je-books-dropdown-item:disabled { cursor: default; opacity: 0.55; }
            .je-books-dropdown-item-all { font-weight: 600; }
            .je-books-dropdown-item-title { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .je-books-dropdown-item-year { flex: 0 0 auto; opacity: 0.6; font-size: 0.85em; }
            .je-books-dropdown-item-status { flex: 0 0 auto; opacity: 0.75; font-size: 0.8em; white-space: nowrap; }
            /* A book row holds its own buttons, so unlike "Request All Books"
               the row itself isn't clickable. */
            div.je-books-dropdown-item { cursor: default; box-sizing: border-box; }
            div.je-books-dropdown-item:hover { background: none; }
            .je-books-dropdown-actions { flex: 0 0 auto; display: flex; flex-direction: column; gap: 0.3em; }
            .je-books-dropdown-action {
                padding: 0.35em 0.7em; border: none; border-radius: 4px; color: #fff;
                background: rgba(255,255,255,0.14); font-size: 0.8em; cursor: pointer; white-space: nowrap;
            }
            .je-books-dropdown-action:hover:not(:disabled), .je-books-dropdown-action:focus-visible { background: rgba(255,255,255,0.28); }
            .je-books-dropdown-action:disabled { cursor: default; opacity: 0.55; }
            .je-books-dropdown-divider { height: 1px; margin: 0.3em 0.6em; background: rgba(255,255,255,0.12); }
        `;
        document.head.appendChild(style);
    }

    /**
     * A Request button wired to JE.jellyseerrAPI.requestBook, styled and
     * animated exactly like the movie/show/music cards' request button.
     * Used both in the author detail modal (whole-author requests) and
     * directly on search-row cards. Unlike music.js's buildRequestButton,
     * there's no lazy id resolution step -- authorName/title are known the
     * moment a search result exists, so `resolve` just packages them.
     * @param {function(): {authorName: string, title?: string, series?: boolean}} resolve
     * @param {{alreadyAdded?: boolean, label?: string}} [opts]
     * @returns {HTMLButtonElement}
     */
    function buildRequestButton(resolve, { alreadyAdded = false, label } = {}) {
        const icons = JE.jellyseerrUI?.icons || {};
        const requestLabel = label || t('books_request_button', 'Request');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `jellyseerr-request-button ${alreadyAdded ? 'jellyseerr-button-pending' : 'jellyseerr-button-request'}`;
        btn.disabled = alreadyAdded;
        btn.innerHTML = alreadyAdded
            ? `${icons.pending || icons.requested || ''}<span>${t('books_requested_button', 'Already Requested')}</span>`
            : `${icons.request || ''}<span>${requestLabel}</span>`;

        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (btn.disabled) return;
            btn.disabled = true;
            btn.innerHTML = `<span>${t('books_requesting', 'Requesting…')}</span><span class="jellyseerr-button-spinner"></span>`;
            try {
                const { authorName, title, series } = resolve();
                await JE.jellyseerrAPI.requestBook(authorName, title, series);
                btn.classList.remove('jellyseerr-button-request');
                btn.classList.add('jellyseerr-button-pending');
                btn.innerHTML = `${icons.pending || icons.requested || ''}<span>${t('books_requested_button', 'Already Requested')}</span>`;
                JE.toast(t(
                    title ? 'books_request_with_series_success' : 'books_request_success',
                    title ? 'Book requested, along with its series if it has one!' : 'Author requested!'
                ), 3000);
            } catch (error) {
                console.error('🪼 Jellyfin Enhanced: Books: request failed:', error);
                btn.disabled = false;
                btn.innerHTML = `${icons.request || ''}<span>${requestLabel}</span>`;
                JE.toast(t('books_request_error', 'Something went wrong requesting this.'), 3000);
            }
        });

        return btn;
    }

    /**
     * Runs one dropdown item's request, flipping its status text through
     * requesting/requested/failed states in place -- the dropdown-item
     * analogue of buildRequestButton's own inline state handling above.
     * Mirrors music.js's runDropdownRequest.
     * @param {HTMLButtonElement} itemEl
     * @param {HTMLElement} statusEl
     * @param {{authorName: string, title?: string, series?: boolean}} ids
     * @param {string} idleLabel
     * @param {string} successToast
     * @returns {Promise<boolean>}
     */
    async function runDropdownRequest(itemEl, statusEl, ids, idleLabel, successToast) {
        itemEl.disabled = true;
        if (statusEl) statusEl.textContent = t('books_requesting', 'Requesting…');
        try {
            await JE.jellyseerrAPI.requestBook(ids.authorName, ids.title, ids.series);
            if (statusEl) statusEl.textContent = t('books_requested_button', 'Already Requested');
            JE.toast(successToast, 3000);
            return true;
        } catch (error) {
            console.error('🪼 Jellyfin Enhanced: Books: request failed:', error);
            itemEl.disabled = false;
            if (statusEl) statusEl.textContent = idleLabel;
            JE.toast(t('books_request_error', 'Something went wrong requesting this.'), 3000);
            return false;
        }
    }

    /**
     * The author modal's "Request" control. A plain whole-author
     * buildRequestButton when there's no bibliography to pick from;
     * otherwise a dropdown whose top entry requests the whole author
     * ("Request All Books") and whose remaining entries each request one
     * book, or -- when Readarr knows it belongs to one -- its whole series.
     * Mirrors music.js's buildArtistRequestDropdown.
     * @param {Object} author - As returned by fetchBookAuthor (includes
     *   works, each with id/title/firstPublishDate/alreadyAdded/seriesTitle).
     * @returns {HTMLElement}
     */
    function buildAuthorRequestDropdown(author) {
        const works = author.works || [];
        if (!works.length) {
            return buildRequestButton(
                () => ({ authorName: author.name }),
                { alreadyAdded: author.alreadyAdded }
            );
        }

        const icons = JE.jellyseerrUI?.icons || {};
        const wrap = document.createElement('div');
        wrap.className = 'je-books-request-dropdown';

        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'jellyseerr-request-button jellyseerr-button-request je-books-request-dropdown-toggle';
        toggle.setAttribute('aria-haspopup', 'true');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = `${icons.request || ''}<span>${t('books_request_button', 'Request')}</span>` +
            `<svg class="je-books-dropdown-caret" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>`;

        const menu = document.createElement('div');
        menu.className = 'je-books-request-dropdown-menu';
        menu.hidden = true;

        // Same overflow-clipping workaround music.js's dropdown needs: the
        // mount (.je-more-info-actions, shared with movie/TV/music) has
        // overflow: hidden so those pill-shaped buttons never poke out --
        // which would otherwise also clip this menu even while "open".
        function setMountOverflow(value) {
            const mount = wrap.closest('.je-more-info-actions');
            if (mount) mount.style.overflow = value;
        }
        function closeMenu() {
            menu.hidden = true;
            wrap.removeAttribute('data-open');
            toggle.setAttribute('aria-expanded', 'false');
            setMountOverflow('');
        }
        function openMenu() {
            menu.hidden = false;
            wrap.setAttribute('data-open', 'true');
            toggle.setAttribute('aria-expanded', 'true');
            setMountOverflow('visible');
            // On a narrow screen, move left until the row buttons fit.
            menu.style.left = '0';
            const overflow = menu.getBoundingClientRect().right + 8 - document.documentElement.clientWidth;
            if (overflow > 0) menu.style.left = `${-overflow}px`;
        }
        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            if (menu.hidden) openMenu(); else closeMenu();
        });

        // "Request All Books" -- the same whole-author request the plain
        // button makes (authorName only, no title). author.alreadyAdded
        // only means the author row exists in Readarr (true even after
        // just one book-level request, monitor: 'none' -- see
        // server/routes/books.ts's /request route), so this instead checks
        // whether every work this dropdown lists is already monitored, same
        // reasoning as music.js's allAlbumsAlready.
        const allWorksAlready = works.every((w) => w.alreadyAdded);
        const allItem = document.createElement('button');
        allItem.type = 'button';
        allItem.className = 'je-books-dropdown-item je-books-dropdown-item-all';
        allItem.disabled = allWorksAlready;
        const allStatus = document.createElement('span');
        allStatus.className = 'je-books-dropdown-item-status';
        allStatus.textContent = allWorksAlready
            ? t('books_requested_button', 'Already Requested')
            : t('books_request_all_books', 'Request All Books');
        allItem.appendChild(allStatus);
        allItem.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (allItem.disabled) return;
            closeMenu();
            const ok = await runDropdownRequest(
                allItem, allStatus, { authorName: author.name },
                t('books_request_all_books', 'Request All Books'),
                t('books_request_success', 'Author requested!')
            );
            if (ok) {
                allItem.disabled = true;
                works.forEach((w) => { w.alreadyAdded = true; });
                redrawAll();
                toggle.classList.remove('jellyseerr-button-request');
                toggle.classList.add('jellyseerr-button-pending');
                toggle.innerHTML = `${icons.pending || icons.requested || ''}<span>${t('books_requested_button', 'Already Requested')}</span>` +
                    `<svg class="je-books-dropdown-caret" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
            }
        });
        menu.appendChild(allItem);

        const divider = document.createElement('div');
        divider.className = 'je-books-dropdown-divider';
        menu.appendChild(divider);

        // One request can change several rows (a series request covers its
        // other books too), so every row redraws its buttons from works.
        const redraws = [];
        const redrawAll = () => redraws.forEach((redraw) => redraw());
        const seriesOf = (work) => works.filter((w) => w.seriesTitle === work.seriesTitle);

        works.forEach((work) => {
            const item = document.createElement('div');
            item.className = 'je-books-dropdown-item';

            const title = document.createElement('span');
            title.className = 'je-books-dropdown-item-title';
            const displayTitle = work.seriesTitle ? `${work.title} (${work.seriesTitle})` : work.title;
            title.title = displayTitle;
            title.textContent = displayTitle;
            item.appendChild(title);

            const year = work.firstPublishDate ? work.firstPublishDate.slice(0, 4) : '';
            if (year) {
                const yearEl = document.createElement('span');
                yearEl.className = 'je-books-dropdown-item-year';
                yearEl.textContent = year;
                item.appendChild(yearEl);
            }

            const actions = document.createElement('div');
            actions.className = 'je-books-dropdown-actions';
            item.appendChild(actions);

            const addAction = (label, series) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'je-books-dropdown-action';
                btn.textContent = label;
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    if (btn.disabled) return;
                    const ok = await runDropdownRequest(
                        btn, btn, { authorName: author.name, title: work.title, series }, label,
                        series
                            ? t('books_request_series_success', 'Series requested!')
                            : t('books_request_book_success', 'Book requested!')
                    );
                    if (!ok) return;
                    (series ? seriesOf(work) : [work]).forEach((w) => { w.alreadyAdded = true; });
                    redrawAll();
                });
                actions.appendChild(btn);
            };

            const redraw = () => {
                actions.textContent = '';
                if (work.alreadyAdded) {
                    const status = document.createElement('span');
                    status.className = 'je-books-dropdown-item-status';
                    status.textContent = t('books_requested_button', 'Already Requested');
                    actions.appendChild(status);
                } else {
                    addAction(t('books_request_book_button', 'Request Book'), false);
                }
                if (work.seriesTitle && !seriesOf(work).every((w) => w.alreadyAdded)) {
                    addAction(t('books_request_series_button', 'Request Series'), true);
                }
            };
            redraws.push(redraw);
            redraw();
            menu.appendChild(item);
        });

        // Document-level listeners need explicit cleanup, same reasoning as
        // music.js's dropdown.
        const onDocClick = (e) => { if (!wrap.contains(e.target)) closeMenu(); };
        const onDocKeydown = (e) => { if (e.key === 'Escape') closeMenu(); };
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onDocKeydown);
        wrap._jeDropdownCleanup = () => {
            document.removeEventListener('click', onDocClick);
            document.removeEventListener('keydown', onDocKeydown);
            setMountOverflow('');
        };

        wrap.appendChild(toggle);
        wrap.appendChild(menu);
        return wrap;
    }

    /**
     * The same small circular refresh control jellyseerr.js/music.js put
     * beside their "Discover on Seerr" heading. Clicking it dispatches
     * 'je-books-manual-refresh', our own row's analogue of music.js's
     * 'je-music-manual-refresh'.
     * @returns {HTMLButtonElement}
     */
    function buildRefreshButton() {
        const refreshBtn = document.createElement('button');
        refreshBtn.className = 'jellyseerr-refresh-btn';
        refreshBtn.setAttribute('aria-label', t('books_refresh_button', 'Refresh'));
        refreshBtn.title = t('books_refresh_button', 'Refresh');
        refreshBtn.style.marginLeft = '0.5em';
        refreshBtn.style.verticalAlign = 'middle';
        refreshBtn.style.background = 'none';
        refreshBtn.style.border = 'none';
        refreshBtn.style.cursor = 'pointer';
        refreshBtn.style.display = 'inline-flex';
        refreshBtn.style.alignItems = 'center';
        refreshBtn.style.justifyContent = 'center';
        refreshBtn.style.padding = '0';
        const icon = document.createElement('span');
        icon.className = 'material-icons jellyseerr-refresh-icon';
        icon.textContent = 'refresh';
        icon.style.transition = 'transform 0.5s cubic-bezier(.4,2,.6,1)';
        refreshBtn.appendChild(icon);
        refreshBtn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            icon.style.transform = 'rotate(360deg)';
            setTimeout(() => { icon.style.transform = ''; }, 500);
            document.dispatchEvent(new CustomEvent('je-books-manual-refresh'));
        });
        // Same selectors/rules jellyseerr.js's/music.js's own refresh button
        // use -- guarded by the same shared style id so whichever row
        // renders first is the one that actually injects it.
        if (!document.getElementById('jellyseerr-refresh-style')) {
            const style = document.createElement('style');
            style.id = 'jellyseerr-refresh-style';
            style.textContent = `
                .jellyseerr-refresh-btn:focus { outline: none; }
                .jellyseerr-refresh-icon { color: #fff; filter: opacity(0.6); }
                .jellyseerr-refresh-btn:hover .jellyseerr-refresh-icon { color: #fff; filter: opacity(0.9); }
            `;
            document.head.appendChild(style);
        }
        return refreshBtn;
    }

    // ================================
    // Author "more info" modal
    // ================================
    // Same reasoning as music.js's artist modal: reuses only the
    // .je-more-info-modal shell/CSS, not modal.js's TMDB-specific internals.
    let authorModal = null;
    let authorModalHistoryActive = false;
    let authorModalPopPending = false;

    function buildAuthorModalContent(author) {
        const backdropUrl = ''; // Open Library has no separate backdrop art.
        const posterUrl = isSafeAuthorImageUrl(author.imageUrl) ? author.imageUrl : noPosterUrl();
        const works = author.works || [];
        const icons = JE.jellyseerrUI?.icons || {};

        return `
            <div class="modal-overlay">
                <div class="modal-container">
                    <button class="modal-refresh" aria-label="${t('books_refresh_button', 'Refresh')}" title="${t('books_refresh_button', 'Refresh status')}">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="23 4 23 10 17 10"></polyline>
                            <polyline points="1 20 1 14 7 14"></polyline>
                            <path d="M3.51 9a9 9 0 0 1 14.85-3.36M20.49 15a9 9 0 0 1-14.85 3.36"></path>
                        </svg>
                    </button>
                    <button class="modal-close" aria-label="${t('books_close_button', 'Close')}">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>

                    <div class="modal-backdrop"${backdropUrl ? ` style="background-image: url('${backdropUrl}');"` : ''}>
                        <div class="je-modal-backdrop-overlay"></div>
                    </div>

                    <div class="modal-content">
                        <div class="modal-main">
                            <div class="modal-left">
                                <div class="header-section">
                                    <div class="header-poster">
                                        <img src="${posterUrl}" alt="${JE.escapeHtml(author.name)}" />
                                    </div>
                                    <div class="header-info">
                                        <div class="title-row">
                                            <h1 class="title">${JE.escapeHtml(author.name)}</h1>
                                        </div>
                                        <div class="meta-info">
                                            <span>${author.bio ? JE.escapeHtml(author.bio).slice(0, 220) : t('books_card_overview', 'Discovered via Open Library')}</span>
                                        </div>
                                        <div class="je-more-info-actions" data-mount="je-books-actions"></div>
                                    </div>
                                </div>

                                ${works.length ? `
                                    <div class="cast-section">
                                        <h3>${t('books_bibliography', 'Bibliography')}</h3>
                                        <div class="cast-scroll">
                                            ${works.map((w) => `
                                                <div class="cast-member">
                                                    <div class="person-avatar">${BOOK_ICON}</div>
                                                    <div class="person-name" title="${JE.escapeHtml(w.title)}">${JE.escapeHtml(w.title)}</div>
                                                    <div class="person-character">${w.firstPublishDate ? JE.escapeHtml(w.firstPublishDate.slice(0, 4)) : ''}</div>
                                                </div>
                                            `).join('')}
                                        </div>
                                    </div>
                                ` : ''}
                            </div>

                            <div class="modal-right">
                                <div class="je-more-info-right-panel">
                                    <div class="je-more-info-stats-panel">
                                        ${author.birthYear ? `
                                            <div class="je-more-info-stat-row">
                                                <div class="je-more-info-stat-label">${t('books_stat_born', 'Born')}</div>
                                                <div class="je-more-info-stat-value">${JE.escapeHtml(author.birthYear)}</div>
                                            </div>
                                        ` : ''}
                                        ${works.length ? `
                                            <div class="je-more-info-stat-row">
                                                <div class="je-more-info-stat-label">${t('books_stat_books', 'Books')}</div>
                                                <div class="je-more-info-stat-value">${works.length}</div>
                                            </div>
                                        ` : ''}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    function renderAuthorModalActions(modal, author) {
        const mount = modal.querySelector('[data-mount="je-books-actions"]');
        if (!mount) return;
        if (mount._jeDropdownCleanup) {
            mount._jeDropdownCleanup();
            mount._jeDropdownCleanup = null;
        }
        mount.innerHTML = '';
        if (author.canRequest) {
            const control = buildAuthorRequestDropdown(author);
            if (control._jeDropdownCleanup) mount._jeDropdownCleanup = control._jeDropdownCleanup;
            mount.appendChild(control);
        } else {
            const note = document.createElement('span');
            note.className = 'je-more-info-stat-value';
            note.textContent = t('books_no_readarr', 'No Readarr server is configured.');
            mount.appendChild(note);
        }
    }

    function closeAuthorModal() {
        authorModalHistoryActive = false;
        authorModalPopPending = false;
        if (!authorModal) return;
        const closing = authorModal;
        authorModal = null;
        closing.classList.remove('active');
        if (closing._jeCleanup) closing._jeCleanup();
        const mount = closing.querySelector('[data-mount="je-books-actions"]');
        if (mount?._jeDropdownCleanup) mount._jeDropdownCleanup();
        setTimeout(() => closing.remove(), 300);
    }

    function dismissAuthorModal() {
        if (!authorModalHistoryActive) {
            closeAuthorModal();
            return;
        }
        if (authorModalPopPending) return;
        authorModalPopPending = true;
        history.back();
    }

    window.addEventListener('popstate', () => {
        if (!authorModalHistoryActive) return;
        authorModalHistoryActive = false;
        authorModalPopPending = false;
        closeAuthorModal();
    });

    async function openAuthorModal(olid) {
        injectStyles();
        const author = await JE.jellyseerrAPI.fetchBookAuthor(olid);
        if (!author) {
            JE.toast?.(t('books_no_results', 'Could not load this author.'), 3000);
            return;
        }

        if (authorModal) closeAuthorModal();

        const modal = document.createElement('div');
        modal.className = 'je-more-info-modal';
        modal.innerHTML = buildAuthorModalContent(author);
        document.body.appendChild(modal);
        authorModal = modal;
        renderAuthorModalActions(modal, author);

        modal.addEventListener('click', (e) => {
            if (e.target === modal || e.target.classList.contains('modal-overlay')) {
                dismissAuthorModal();
            }
        });
        modal.querySelector('.modal-close')?.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dismissAuthorModal();
        });
        modal.querySelector('.modal-refresh')?.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const btn = e.currentTarget;
            btn.classList.add('loading');
            btn.disabled = true;
            try {
                const fresh = await JE.jellyseerrAPI.fetchBookAuthor(olid);
                if (authorModal !== modal) return; // closed/replaced while refreshing
                if (fresh) renderAuthorModalActions(modal, fresh);
            } finally {
                btn.classList.remove('loading');
                btn.disabled = false;
            }
        });

        const handleEscape = (e) => { if (e.key === 'Escape') dismissAuthorModal(); };
        document.addEventListener('keydown', handleEscape);
        modal._jeCleanup = () => document.removeEventListener('keydown', handleEscape);

        if (!authorModalHistoryActive) {
            history.pushState(null, '', location.href);
            authorModalHistoryActive = true;
        }

        requestAnimationFrame(() => modal.classList.add('active'));
    }

    // ================================
    // Native search-page integration
    // ================================
    // Mirrors music.js's own row, which in turn mirrors jellyseerr.js's
    // "Discover on Seerr" row for movies/shows: no infinite scroll,
    // pagination, or collection lookups -- Open Library's first page of
    // author matches is already a short, ranked list.
    const SEARCH_SECTION_ID = 'je-books-search-section';
    let searchRowDebounce = null;
    let searchRowAbort = null;

    function removeSearchRowSection() {
        const section = document.getElementById(SEARCH_SECTION_ID);
        if (!section) return;
        section.querySelectorAll('.jellyseerr-card').forEach((card) => bookCardStates.delete(card));
        section.remove();
    }

    // ---- Card hover-to-request, the same mechanism ui-cards.js/music.js use ----
    const bookCardStates = new Map();
    const boundBookContainers = new WeakSet();

    function createCardOverview(state) {
        const overview = document.createElement('div');
        overview.className = 'jellyseerr-overview';
        overview.style.cursor = 'default';
        overview.innerHTML = `<div class="content">${JE.escapeHtml(t('books_card_overview', 'Discovered via Open Library'))}</div>`;
        state.overview = overview;
        state.cardScalable.appendChild(overview);
        // A card that matched by book title (see books.ts's /search route)
        // requests that book and the rest of its series, if it's in one,
        // rather than the whole author. The author modal has the choice of
        // just the one book.
        const isBookMatch = state.author.matchType === 'book' && state.author.matchTitle;
        state.button = buildRequestButton(
            () => isBookMatch
                ? { authorName: state.author.name, title: state.author.matchTitle, series: true }
                : { authorName: state.author.name },
            { label: isBookMatch ? t('books_request_with_series_button', 'Request + Series') : undefined }
        );
        overview.appendChild(state.button);
    }

    function removeCardOverview(state) {
        if (state.overview?.parentNode) state.overview.parentNode.removeChild(state.overview);
        state.overview = null;
        state.button = null;
    }

    function bookCardEventTarget(container, e) {
        const target = e.target;
        if (!(target instanceof Element)) return null;
        const card = target.closest('.jellyseerr-card');
        if (!card || card.parentElement !== container) return null;
        const state = bookCardStates.get(card);
        return state ? { card, state, target } : null;
    }

    function onBookCardHoverBoundary(container, e, entering) {
        const target = e.target;
        if (!(target instanceof Element) || !target.classList.contains('cardScalable')) return;
        const hit = bookCardEventTarget(container, e);
        if (!hit || target !== hit.state.cardScalable) return;
        if (entering) {
            if (!hit.state.overview) createCardOverview(hit.state);
        } else {
            removeCardOverview(hit.state);
        }
    }

    function onBookCardClick(container, e) {
        const hit = bookCardEventTarget(container, e);
        if (!hit) return;
        const { state, target } = hit;
        if (target.closest('.jellyseerr-request-button')) return; // its own listener handles this
        if (target.closest('.jellyseerr-overview')) {
            e.preventDefault();
            e.stopPropagation();
            openAuthorModal(state.author.olid);
            return;
        }
        if (target.closest('.jellyseerr-more-info-link')) {
            e.preventDefault();
            e.stopPropagation();
            openAuthorModal(state.author.olid);
            return;
        }
        if (target.closest('.jellyseerr-poster-image') === state.imageContainer) {
            e.preventDefault();
            e.stopPropagation();
            if (!state.overview) createCardOverview(state);
            openAuthorModal(state.author.olid);
        }
    }

    function onBookCardKeydown(container, e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const hit = bookCardEventTarget(container, e);
        if (!hit || hit.target.closest('.jellyseerr-poster-image') !== hit.state.imageContainer) return;
        e.preventDefault();
        if (!hit.state.overview) createCardOverview(hit.state);
        else removeCardOverview(hit.state);
    }

    function addDelegatedTapListener(container, onTap) {
        let startX = 0, startY = 0, moved = false;
        container.addEventListener('touchstart', (e) => {
            const t0 = e.touches[0];
            startX = t0.clientX; startY = t0.clientY; moved = false;
        }, { passive: true });
        container.addEventListener('touchmove', (e) => {
            const t0 = e.touches[0];
            if (Math.abs(t0.clientX - startX) > 10 || Math.abs(t0.clientY - startY) > 10) moved = true;
        }, { passive: true });
        container.addEventListener('touchend', (e) => {
            if (moved) return;
            const hit = bookCardEventTarget(container, e);
            if (hit && hit.target.closest('.jellyseerr-poster-image') === hit.state.imageContainer) onTap(hit.state);
        }, { passive: true });
    }

    function bindBookCardContainer(container) {
        if (boundBookContainers.has(container)) return;
        boundBookContainers.add(container);
        container.addEventListener('click', (e) => onBookCardClick(container, e));
        container.addEventListener('keydown', (e) => onBookCardKeydown(container, e));
        container.addEventListener('mouseenter', (e) => onBookCardHoverBoundary(container, e, true), true);
        container.addEventListener('mouseleave', (e) => onBookCardHoverBoundary(container, e, false), true);
        addDelegatedTapListener(container, (state) => {
            if (!state.overview) createCardOverview(state);
        });
    }

    /**
     * Builds a search-row card with the exact markup/classes
     * createJellyseerrCard/music.js's buildSearchRowCard use, so the shared
     * hover-to-request mechanism above and all of ui-styles.js's card CSS
     * apply unmodified. Only the poster art (an icon instead of a photo
     * when Open Library has none) is books-specific.
     * @param {Object} author - olid, name, birthDate, topWork, workCount, imageUrl
     * @returns {HTMLElement}
     */
    function buildSearchRowCard(author) {
        const card = document.createElement('div');
        card.className = 'card overflowPortraitCard card-hoverable card-withuserdata jellyseerr-card';
        card.setAttribute('data-olid', author.olid);
        // A card that matched by book title shows that book's own cover
        // (matchCoverUrl, from Open Library's work-search doc -- see
        // books.ts) instead of the author's headshot, when one is
        // available -- falls back to the author photo, then the shared
        // "no poster" placeholder, same chain music.js's fallbackImageUrl
        // feeds into for a song match's Deezer artist photo.
        const posterUrl = isSafeAuthorImageUrl(author.matchCoverUrl)
            ? author.matchCoverUrl
            : isSafeAuthorImageUrl(author.imageUrl) ? author.imageUrl : noPosterUrl();
        // Same meta row shape ui-cards.js's/music.js's cards use (Seerr icon
        // + year) -- the author's birth year when Open Library has one,
        // "N/A" otherwise. The server's /search now also matches by book
        // title, not just author name (see books.ts's mergeMusicSearchResults-
        // style merge) -- an author can show up here because one of their
        // books matched, not their own name. When that's why this card is
        // here, say so (e.g. "Book: The Phoenix Project") instead of
        // silently showing an author whose name has nothing to do with what
        // was typed.
        const matchContext = author.matchType === 'book' && author.matchTitle
            ? `${t('books_match_book', 'Book')}: ${author.matchTitle}`
            : null;
        const year = matchContext || author.birthDate || t('books_meta_na', 'N/A');
        card.innerHTML = `
            <div class="cardBox cardBox-bottompadded">
                <div class="cardScalable">
                    <div class="cardPadder cardPadder-overflowPortrait"></div>
                    <div class="cardImageContainer coveredImage cardContent jellyseerr-poster-image focusable" style="cursor: pointer; background-image: url('${posterUrl}');" tabindex="0">
                        <div class="jellyseerr-media-badge jellyseerr-media-badge-books">${JE.escapeHtml(t('books_card_badge', 'Books'))}</div>
                    </div>
                    <div class="cardOverlayContainer" style="pointer-events: none;"></div>
                </div>
                <div class="cardText cardTextCentered cardText-first">
                    <a is="emby-linkbutton" href="#" class="jellyseerr-more-info-link"><bdi>${JE.escapeHtml(author.name)}</bdi></a>
                </div>
                <div class="cardText cardTextCentered cardText-secondary jellyseerr-meta">
                    <img class="jellyseerr-icon-on-card" src="${JE.cdn.selfhst('svg/seerr.svg')}" alt="Seerr">
                    <bdi>${JE.escapeHtml(year)}</bdi>
                </div>
            </div>
        `;

        const cardScalable = card.querySelector('.cardScalable');
        const imageContainer = card.querySelector('.jellyseerr-poster-image');
        bookCardStates.set(card, { author, cardScalable, imageContainer, overview: null, button: null });

        return card;
    }

    function renderSearchRowSection(results) {
        removeSearchRowSection();
        if (!results.length) return;
        injectStyles();

        const searchPage = document.querySelector('#searchPage:not(.hide)');
        if (!searchPage) return;

        const section = document.createElement('div');
        section.id = SEARCH_SECTION_ID;
        section.className = 'verticalSection emby-scroller-container je-books-search-section';

        const title = document.createElement('h2');
        title.className = 'sectionTitle sectionTitle-cards focuscontainer-x padded-left padded-right';
        title.textContent = t('books_discover_title', 'Discover Books on Seerr');
        title.appendChild(buildRefreshButton());
        section.appendChild(title);

        const scroller = document.createElement('div');
        scroller.setAttribute('is', 'emby-scroller');
        scroller.className = 'padded-top-focusscale padded-bottom-focusscale emby-scroller';
        scroller.dataset.horizontal = 'true';
        scroller.dataset.centerfocus = 'card';

        const itemsContainer = document.createElement('div');
        itemsContainer.setAttribute('is', 'emby-itemscontainer');
        itemsContainer.className = 'focuscontainer-x itemsContainer scrollSlider';
        results.forEach((author) => itemsContainer.appendChild(buildSearchRowCard(author)));
        bindBookCardContainer(itemsContainer);
        scroller.appendChild(itemsContainer);
        section.appendChild(scroller);

        // Mount inside the movies/shows "Discover on Seerr" section's own
        // slot when it's there (ui-results.js's je-books-slot), same
        // reasoning as music.js's je-music-slot: this row then moves as
        // part of that section instead of needing its own position kept in
        // sync with it. Otherwise fall back to placing it directly.
        const booksSlot = searchPage.querySelector('.jellyseerr-section .je-books-slot');
        if (booksSlot) {
            booksSlot.appendChild(section);
            return;
        }
        const resultsContainer = searchPage.querySelector('.searchResults, [class*="searchResults"], .padded-top.padded-bottom-page');
        (resultsContainer || searchPage).appendChild(section);
    }

    function runSearchRow(query, { skipCache = false } = {}) {
        if (searchRowAbort) searchRowAbort.abort();

        if (!query) {
            removeSearchRowSection();
            return;
        }

        searchRowAbort = new AbortController();
        const { signal } = searchRowAbort;

        JE.jellyseerrAPI.bookSearch(query, { signal, skipCache }).then((data) => {
            if (signal.aborted) return;
            renderSearchRowSection(data?.results || []);
        }).catch((error) => {
            if (error?.name === 'AbortError') return;
            console.error('🪼 Jellyfin Enhanced: Books: search-row failed:', error);
            removeSearchRowSection();
        });
    }

    function handleNativeSearchInput(event) {
        const query = (event.target.value || '').trim();
        clearTimeout(searchRowDebounce);
        if (!query) {
            runSearchRow(query);
            return;
        }
        // "Only search Seerr on Enter": mirrors jellyseerr.js's/music.js's
        // own gating for their rows. This row just waits, keeping whatever
        // it last showed, until Enter (or the search icon) commits the
        // query via commitSearchRow() below.
        if (JE.pluginConfig?.JellyseerrSearchOnEnterOnly === true) return;
        searchRowDebounce = setTimeout(() => runSearchRow(query), 400);
    }

    /**
     * Runs the row's search immediately -- the Enter/search-icon/refresh
     * counterpart to handleNativeSearchInput's debounced typing path.
     * Always runs on Enter, regardless of the "only search on Enter"
     * setting: that setting controls whether typing auto-searches at all,
     * not this row's one deliberate search per commit.
     * @param {HTMLInputElement} input
     */
    function commitSearchRow(input) {
        clearTimeout(searchRowDebounce);
        const query = (input.value || '').trim();
        if (!query) return;
        runSearchRow(query);
    }

    function attachNativeSearchListener() {
        const input = document.querySelector('#searchPage #searchTextInput');
        if (!input || input.dataset.jeBooksAttached) return;
        input.dataset.jeBooksAttached = 'true';
        input.addEventListener('input', handleNativeSearchInput);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') commitSearchRow(input);
        });
        input.closest('form')?.addEventListener('submit', () => commitSearchRow(input));
        if (input.value.trim()) runSearchRow(input.value.trim());
    }

    function cleanupIfSearchPageGone() {
        if (!document.querySelector('#searchPage:not(.hide) #searchTextInput')) {
            removeSearchRowSection();
        }
    }

    // Mirrors music.js's own 'je-music-manual-refresh' listener: re-run the
    // row's current query bypassing the cache instead of touching
    // .jellyseerr-section.
    let manualRefreshListenerAttached = false;
    function attachManualRefreshListener() {
        if (manualRefreshListenerAttached) return;
        manualRefreshListenerAttached = true;
        document.addEventListener('je-books-manual-refresh', () => {
            const input = document.querySelector('#searchPage #searchTextInput');
            const query = (input?.value || '').trim();
            if (query) runSearchRow(query, { skipCache: true });
        });
    }

    /**
     * Wires up the "Discover Books on Seerr" row on Jellyfin's native
     * search page, alongside its existing movies/shows and music rows.
     * Safe to call once at startup; re-attaches itself across SPA
     * navigation.
     */
    JE.initializeBookSearchSection = function() {
        if (!JE.pluginConfig?.JellyseerrEnabled) return;
        if (!JE.jellyseerrAPI?.bookSearch) return;

        attachNativeSearchListener();
        attachManualRefreshListener();
        JE.core.dom.onBodyMutation('je-books-search-attach', () => {
            attachNativeSearchListener();
            cleanupIfSearchPageGone();
        });
        window.addEventListener('popstate', cleanupIfSearchPageGone);
        window.addEventListener('hashchange', cleanupIfSearchPageGone);
    };
})(window.JellyfinEnhanced);
