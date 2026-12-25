import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHarness, englishT, plain } from '../helpers/harness.mjs';

const until = async (find) => {
  for (let i = 0; i < 200; i++) {
    const found = find();
    if (found) return found;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('timed out');
};

/** Search for an author on the native search page and open their window. */
async function openAuthor(t, works, match = { matchType: 'author' }) {
  const requests = [];
  const h = createHarness({
    html: '<div id="searchPage"><input id="searchTextInput" value="Gene Kim"><div class="searchResults"></div></div>',
    JE: {
      t: englishT, escapeHtml: value => String(value), toast() {},
      pluginConfig: { JellyseerrEnabled: true },
      cdn: { url: () => '', selfhst: () => '' },
      core: { dom: { onBodyMutation() {} } },
      jellyseerrAPI: {
        bookSearch: async () => ({ results: [{ olid: 'OL1A', name: 'Gene Kim', ...match }] }),
        fetchBookAuthor: async () => ({ olid: 'OL1A', name: 'Gene Kim', canRequest: true, works }),
        requestBook: async (...args) => { requests.push(args); }
      }
    }
  });
  t.after(() => h.close());
  h.load('jellyseerr/books.js');
  h.JE.initializeBookSearchSection();
  const poster = await until(() => h.document.querySelector('.jellyseerr-poster-image'));
  const card = poster.closest('.cardScalable');
  poster.click();
  await until(() => h.document.querySelector('.je-books-request-dropdown-menu'));
  const row = title => [...h.document.querySelectorAll('div.je-books-dropdown-item')]
    .find(r => r.querySelector('.je-books-dropdown-item-title').textContent.startsWith(title));
  return {
    requests, card,
    labels: title => plain([...row(title).querySelector('.je-books-dropdown-actions').children].map(e => e.textContent)),
    click: async (title, label) => {
      [...row(title).querySelectorAll('button')].find(b => b.textContent === label).click();
      await new Promise(r => setTimeout(r, 20));
    }
  };
}

const works = () => [
  { id: '1', title: 'The Phoenix Project', seriesTitle: 'The Phoenix Project', alreadyAdded: false },
  { id: '2', title: 'The Unicorn Project', seriesTitle: 'The Phoenix Project', alreadyAdded: false },
  { id: '3', title: 'Vibe Coding', alreadyAdded: false }
];

test('a book in a series offers both choices, a standalone book only one', async t => {
  const a = await openAuthor(t, works());
  assert.deepEqual(a.labels('The Phoenix Project'), ['Request Book', 'Request Series']);
  assert.deepEqual(a.labels('Vibe Coding'), ['Request Book']);
});

test('Request Book asks for that book and leaves the series available', async t => {
  const a = await openAuthor(t, works());
  await a.click('The Phoenix Project', 'Request Book');
  assert.deepEqual(plain(a.requests), [['Gene Kim', 'The Phoenix Project', false]]);
  assert.deepEqual(a.labels('The Phoenix Project'), ['Already Requested', 'Request Series']);
  assert.deepEqual(a.labels('The Unicorn Project'), ['Request Book', 'Request Series']);
});

test('Request Series asks for the series and marks all its books', async t => {
  const a = await openAuthor(t, works());
  await a.click('The Unicorn Project', 'Request Series');
  assert.deepEqual(plain(a.requests), [['Gene Kim', 'The Unicorn Project', true]]);
  assert.deepEqual(a.labels('The Phoenix Project'), ['Already Requested']);
  assert.deepEqual(a.labels('The Unicorn Project'), ['Already Requested']);
  assert.deepEqual(a.labels('Vibe Coding'), ['Request Book']);
});

test('a book found by title is requested with its series from the search card', async t => {
  const a = await openAuthor(t, works(), { matchType: 'book', matchTitle: 'The Unicorn Project' });
  const button = a.card.querySelector('.jellyseerr-request-button');
  assert.equal(button.textContent, 'Request + Series');
  button.click();
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(plain(a.requests), [['Gene Kim', 'The Unicorn Project', true]]);
});

test('an author found by name is still requested whole', async t => {
  const a = await openAuthor(t, works());
  a.card.querySelector('.jellyseerr-request-button').click();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(a.requests[0][0], 'Gene Kim');
  assert.equal(a.requests[0][1], undefined);
});
