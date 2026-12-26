import type { AddressFault, FailReason } from '../core/ai/service';
import { wayText, type DraftWords } from '../core/draft';
import type { OpenFailure } from '../core/engine';
import type { CsvLabels } from '../core/exportCsv';
import {
  pageRuns,
  type ChangeKind,
  type CompareMode,
  type HistoryText,
  type ReviewStatus,
  type SidePages,
  type StyleChange,
  type Known,
  type SuggestReason,
  type Where,
} from '../core/report';

// Every string the interface shows lives in this folder, one file for each
// language. This one says what a language has to have: the others are typed
// by it.

const stem = (name: string) => name.replace(/\.pdf$/i, '');
/** A date the files give (ISO 8601), as the day it was here. */
const day = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' });
/**
 * Pages of each file for a note: 「旧 2–34 ページ目、新 3・8・15 ページ目ほか 4 ページ」;
 * `all`: every one of them, without 「ほか」.
 */
const sides = (pages: SidePages, all = false) =>
  (['old', 'new'] as const)
    .filter((side) => pages[side].length > 0)
    .map((side) => {
      const { runs, more } = pageRuns(pages[side], all ? Infinity : 4);
      const named = runs.map(([first, last]) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`)).join('・');
      return `${side === 'old' ? '旧' : '新'} ${named} ページ目${more > 0 ? `ほか ${more} ページ` : ''}`;
    })
    .join('、');
/**
 * The word for a part of a page or of a figure, of three times three from the
 * upper left on; none for what goes over all of it.
 */
export const partOf = ({ x, y }: Where['part'], words: readonly (readonly string[])[]): string =>
  x === undefined && y === undefined ? '' : words[y ?? 1]![x ?? 1]!;
const PARTS = [
  ['左上', '上部', '右上'],
  ['左側', '中央', '右側'],
  ['左下', '下部', '右下'],
];
/** Lines of a drawing; null: not how many. */
const strokes = (count: number | null) => (count === null ? '線分' : `線分 ${count}本`);
/**
 * What changed in the look of a text, from what to what: 「文字サイズ
 * 11 → 10.6 pt、右に 90° 回転」. The two sizes are not to be broken over two
 * lines: no-break spaces (the CSV writes plain ones).
 */
const restyledTo = ({ size, turn }: StyleChange) =>
  [
    size && `文字サイズ ${size[0]}\u00a0→\u00a0${size[1]}\u00a0pt`,
    turn !== null && `${Math.abs(turn) === 180 ? '' : turn > 0 ? '右に ' : '左に '}${Math.abs(turn)}° 回転`,
  ]
    .filter(Boolean)
    .join('、');
/** How far a mark was turned, and that it was turned over before. */
const turnedTo = ({ turn, flipped }: Pick<Known, 'turn' | 'flipped'>) =>
  [flipped && '左右反転', turn && `${turn === 180 ? '' : turn > 0 ? '右に ' : '左に '}${Math.abs(turn)}° 回転`].filter(Boolean).join('・');
/** The two file names for the name of an export: once, where both are the same. */
export const stems = (oldName: string, newName: string) =>
  stem(oldName) === stem(newName) ? stem(newName) : `${stem(oldName)}_${stem(newName)}`;

export const ja = {
  appTitle: 'PDF差分',
  language: {
    /** What the switch in the corner of the empty page is, for a screen reader. */
    label: '言語',
  },
  drop: {
    prompt: '旧版と新版のPDFをドロップ',
    /** More files were dropped or chosen than there are free slots: none of them was taken. */
    tooMany: (free: number): string => (free === 1 ? 'あと1つだけ選んでください' : '比べる2つのPDFだけを選んでください'),
    /** Opens the system's own window for choosing files: for those who cannot drag, or do not know to. */
    pick: 'ファイルを選ぶ',
    /** Under the button to choose files: a record from last time goes in with the PDFs. */
    resumeHint: '前回の確認の記録（JSON）があれば、PDF と一緒に入れると続きから確認できます',
    /** Nobody is asked what kind of file this is: who decides… */
    kinds: '図面か文書かは自動で判断します。判断できないときは、どちらで比べるかを選べます',
    /** …what a document is not compared for, and that it can be changed. */
    kindsNote: '文書は文章だけを比べます（図・画像と書式は比べません）。図面と文書は、結果の画面で切り替えられます',
    privacy: 'ファイルはこのブラウザの外に送信されません',
    /** The icon in the corner that leads to the source. */
    repository: 'GitHub リポジトリ',
  },
  /** The tool could not tell how to compare the two files, and asks before it compares them. */
  ask: {
    question: '図面か文書か、自動では判断できませんでした。どちらとして比べますか',
    as: { fixed: '図面・スライド・帳票として比べる', flow: '文書・報告書・契約書として比べる' },
    /** Under the two: the choice is not final. */
    later: '比べたあとでも、上の「図面｜文書」で切り替えられます',
  },
  mode: {
    /** What the two options are, for a screen reader. */
    label: '比べ方',
    /** `short` is the switch in the top bar; `title`, `hint` and `compares` say what it is, on hover. */
    options: {
      fixed: {
        title: '図面・スライド・帳票',
        hint: 'ページごとにレイアウトが決まっているもの',
        compares: '文字・線・画像の違いを、ページごとに比べます',
        short: '図面',
      },
      flow: {
        title: '文書・報告書・契約書',
        hint: '文章が次の行やページに流れるもの',
        compares: '文章だけを比べます。図・画像と書式は比べません',
        short: '文書',
      },
    } satisfies Record<CompareMode, { title: string; hint: string; compares: string; short: string }>,
    /** An option with its hint, on one line. */
    described: (title: string, hint: string) => `${title}（${hint}）`,
  },
  slot: {
    old: '旧',
    new: '新',
    swap: '旧版と新版を入れ替える',
    /** Asked before swapping when there are marks not saved in a record (JSON). */
    swapDiscards: '確認の記録（JSON）に保存していない確認状態やメモなどは失われます。入れ替えますか？',
    loading: '読み込み中…',
    pageCount: (n: number) => `${n} ページ`,
    /** An empty slot, once the other one has a file: what goes in it. */
    empty: (side: 'old' | 'new') => `${side === 'old' ? '旧版' : '新版'}のPDFをドロップ`,
    /** The button that takes a file out of its slot (shown as ×), for a screen reader and on hover. */
    remove: 'このファイルを外す',
  },
  openFailure: {
    encrypted: 'パスワードで保護されているため開けません。パスワードを外したPDFを選んでください',
    corrupt: 'PDFとして読み込めません（破損しているか、PDFではありません）',
    unknown: '読み込みに失敗しました',
  } satisfies Record<OpenFailure, string>,
  page: {
    previous: '前のページ',
    next: '次のページ',
    /** After the box with the number of the page shown, which can be typed over. */
    of: (total: number) => `/ ${total}`,
    /** What the box is, for a screen reader: the number of the page shown, of both files or of one. */
    number: 'ページ番号',
    numberOld: '旧のページ番号',
    numberNew: '新のページ番号',
  },
  view: {
    single: '単体',
    side: '並列',
    overlay: '重ね',
    /** Why 重ね cannot be picked for flowing text. */
    noOverlay: '「文書」で比べるときは使えません',
    /** What the colours of 重ね mean; shown when the pointer rests on it. */
    overlayHint: {
      usual: '旧版だけにあるものは赤、新版だけにあるものは緑、どちらにもあるものは灰色',
      support: '旧版だけにあるものは赤、新版だけにあるものは青、どちらにもあるものは灰色',
    },
    /** …and in the corner of the page while 重ね is on, beside a square of each colour. */
    legend: { oldOnly: '旧だけ', newOnly: '新だけ', both: '両方' },
    /** 単体: beside 新 in the corner of the page, how to see the old one. */
    holdSpace: 'Space長押しで旧',
    /** Space was pressed where it does nothing: where it does, and the button to go there. */
    spaceOnlySingle: 'Space長押しで旧を見られるのは「単体」のときです',
    /** 単体 was left for 並列, to show words found in the old file. */
    turnedForOld: '旧の中の文字を見せるため「並列」にしました',
    toSingle: '単体にする',
    /** 並列 of a document: the switch for scrolling both files in step, and what it does. */
    together: '一緒にスクロール',
    togetherHint: '一方をスクロールすると、もう一方も同じ文章のところへ動きます。外すと、別々にスクロールできます',
    /**
     * A document: the two small pictures in the corner of the pages, and what
     * each does, shown when the pointer rests on it. Neither is called 単体
     * (「单页」, "Single"), which says how many files are shown.
     */
    paging: {
      label: 'ページの送り方',
      options: {
        continuous: { name: '連続スクロール', hint: 'ページを縦につなげて表示します' },
        single: { name: '1ページずつ表示', hint: 'ページの下端でいったん止まり、もう一度スクロールすると次のページに移ります。この URL をブックマークしておくと、次に開いたときもこの表示になります' },
      },
    },
    /** Back to all of the page, after zooming in or going to an item. */
    fit: 'ページ全体',
    fitHint: 'ページ全体を表示します（ページをダブルクリックしても同じ）',
    /**
     * In the corner of a page that has colours, which is shown in grey: shows
     * it in its own, and back again. Why it is grey is said when the pointer
     * rests on it.
     */
    inColour: '元の色で表示',
    inGrey: 'グレーで表示',
    greyHint: '変更の色が分かるように、ページはグレーで表示しています。下の「旧」「新」の図は元の色のままです',
  },
  progress: (done: number, total: number) => `${done} / ${total} ページ`,
  list: {
    /**
     * The first number: how many were added, removed and changed (as flowing
     * text: and moved). Said as the three (four) kinds the buttons under it
     * narrow the list to, not as one of them.
     */
    changes: { fixed: '追加・削除・変更', flow: '追加・削除・変更・移動' } satisfies Record<CompareMode, string>,
    unexplained: '未説明',
    moved: '移動のみ',
    /** What the two numbers beside it are, and what pressing them does; shown when the pointer rests on them. */
    unexplainedHint: '見た目は違うのに、文字や線の変更としては説明できなかったところ。押すと、未説明だけを一覧に表示します',
    /** Under the numbers, where there is any 未説明: what it is, for whoever sees it for the first time. */
    unexplainedNote: '未説明は、見た目は違うのに、文字や線の変更としては説明できなかったところです（画像や塗りつぶしの違いなど）',
    movedHint: '内容は同じで、位置（図では大きさも）だけが変わったもの。押すと一覧とページに表示します',
    /** Over 変更 and 移動: why their numbers add up to more than all the items. */
    movedAndChanged: (count: number) => `移動して文言も変わった ${count} 件は、「変更」と「移動」の両方に数えています`,
    /** Narrowing the list: the box for words (and numbers, as #12), and the kinds of change. */
    search: '一覧とメモを検索（#12 で番号）',
    kinds: '種別で絞り込む',
    /** The button for the items where a number changed, and what it does. */
    numbers: '数字',
    numbersHint: '数字が変わった項目だけを表示（番号の繰り上げ・繰り下げは除く）',
    /** The box to tick beside the kinds, for the colours of eyes weak in red and green (see PaletteSwitch), and what it does. */
    support: '色覚サポート',
    supportHint: '赤と緑が見分けにくい方向けの配色に切り替えます。追加は青、検索した文字は枠付きになります。この URL をブックマークしておくと、次に開いたときもこの配色になります',
    /** Page by page: the choice of what changed. `label` is for a screen reader; `any` is the choice of all. */
    targets: {
      label: '対象で絞り込む',
      any: 'すべての対象',
      text: '文字',
      table: '表',
      stroke: '線・記号',
      page: 'ページの追加・削除',
    },
    /** The choice of state. */
    statuses: {
      label: '状態で絞り込む',
      any: 'すべての状態',
      unreviewed: '未確認',
      approved: '問題なし',
      rejected: '要対応',
      dismissed: '誤検出',
      noted: 'メモあり',
    },
    /** Beside the progress, while some items need something done: a button that shows only those. */
    needsAction: (count: number) => `要対応 ${count} 件`,
    needsActionHint: '要対応の項目だけを表示',
    /**
     * A row's verdict and note, which it shows as marks (✓ ! ✎): in words,
     * in its tooltip and for a screen reader.
     */
    reviewed: (status: string | null, note: string | null) =>
      [status, note === null ? null : `メモ「${note}」`].filter((part) => part !== null).join('・'),
    /** A choice, with how many items it shows. */
    withCount: (name: string, count: number) => `${name}（${count}）`,
    /** While the list is narrowed: how many items it shows, and how many of those are still open. */
    shown: (count: number, open: number): string =>
      open > 0 ? `${count} 件を表示（未確認 ${open}）` : `${count} 件を表示（すべて確認済み）`,
    noMatch: '該当する項目はありません',
    /** The words searched for are in no item: what the search looks in, which is not the whole file. */
    /** Under that: looks for the same words on the pages (see find). */
    findOnPages: 'ページの中を探す',
    noTextMatch: (query: string) => `変更された文字とメモに「${query}」は含まれていません（変わっていない文字は探していません）`,
    clearFilter: '絞り込みを解除',
    /** The words searched for find items, which the rest of the filter hides: "nothing found" would be wrong. */
    hiddenByFilters: (query: string, count: number) => `「${query}」に当たる ${count} 件は、ほかの絞り込みで隠れています`,
    /** Keeps the words searched for, and lets go of the rest of the filter. */
    clearOthers: 'ほかの絞り込みを外す',
    /** While the comparison runs: how far it is, and why the items have no numbers yet. */
    running: (done: number, total: number) => `比較中（${done} / ${total} ページ）。番号は終わってから付きます`,
    /**
     * How far the review has come: items still open, of all there are to
     * review (page by page, 移動のみ apart: unfolding it does not change
     * how much there is to do).
     */
    remaining: (left: number, total: number) => `未確認 残り ${left} / ${total}`,
    /** After it, where the number to review has 未説明 in it besides 追加・削除・変更. */
    withUnexplained: (count: number) => `（未説明 ${count} 件を含む）`,
    allReviewed: (total: number) => `${total} 件すべて確認済み`,
    /** …but for text and lines that only moved, kept folded away. */
    reviewedBut: (total: number, moved: number) => `${total} 件すべて確認済み（ほかに移動のみ ${moved} 件が未確認）`,
    /** Page by page, while 移動のみ is unfolded: how far the review of those has come. */
    movedRemaining: (left: number, total: number) => `移動のみ：未確認 残り ${left} / ${total}`,
    movedAllReviewed: (total: number) => `移動のみ：${total} 件すべて確認済み`,
    /** Goes to the next item of the list not reviewed yet; the key N does the same. */
    next: '次の未確認',
    nextHint: '一覧の次の未確認の項目に移ります',
    /** Takes back the last verdict, shown as ↶ and this. */
    undo: '取り消す',
    /** …what it takes back (`status`: the verdict's name), and the keys that do the same. */
    undoHint: (status: string, item: string, keys: string) => `「${item}」の「${status}」を取り消します（${keys}）`,
    /** Beside a group of the list: how many of its items are not reviewed yet, or that none are left. */
    groupOpen: (left: number) => `残り ${left}`,
    groupDone: '確認済み',
    /** The files look as if the other way of comparing suits them better: why (see suggestedMode). */
    suggest: {
      reflow: '改行の位置やページの区切りがずれて、同じ文章が変更として並んでいるようです。「文書」で比べると、文章の変更だけが並びます（図や線は比べません）',
      drawing: '線の多い図面のようです。「図面」で比べると、線の変更も検出します',
      textless: '多くのページで文字を読み取れません。「図面」で比べると、ページの見た目を比べます',
    } satisfies Record<SuggestReason, string>,
    /**
     * The tool chose how to compare (see core/kind.ts): what it took the files
     * for, what that way does not compare, and the way to the other (`switch`).
     * Where it could not tell, it asked (see `ask`).
     */
    /** Between `found` and what follows in the same line: the end of a sentence. */
    recognizedThen: '。',
    recognized: {
      flow: {
        found: '文書と判断して、文章だけを比べました。図・画像と書式の違いは検出しません',
        /** The button under it: the way to the other. */
        switch: '図面・スライド・帳票に切り替える',
      },
      fixed: {
        found: '図面・スライド・帳票として比べました',
        /** The way to the other, in the same line. */
        switch: '文書に切り替える',
      },
    },
    suggestAction: {
      flow: '「文書」で比べ直す',
      fixed: '「図面」で比べ直す',
    } satisfies Record<CompareMode, string>,
    /** The old file says it is the newer one (ISO 8601 dates, as the files give them). */
    swapped: (old: string, now: string): string =>
      `PDFに記録された日付では、旧のほうが新しくなっています（旧 ${day(old)}、新 ${day(now)}）。旧と新が逆かもしれません`,
    swapAction: '入れ替えて比べ直す',
    /**
     * Two files chosen together were put the other way round from the order
     * they came in, by the dates they give or by their names. Which is which
     * stands at the top, beside 旧 and 新: the names are not said again here.
     */
    ordered: (by: 'dates' | 'names'): string =>
      `${by === 'names' ? 'ファイル名' : 'PDFに記録された日付'}から旧版と新版を判断しました。逆なら上の ⇄ で入れ替えられます`,
    none: '変更なし',
    /** Flowing text with pages that could not be compared: nothing changed in the rest. */
    noneCompared: '比べられた文章には変更がありません',
    /** Under a note that names some of the pages and says 「ほか N ページ」: names all of them. */
    allPages: 'ページ番号をすべて表示',
    /** The two files are the same, byte for byte (the same SHA-256). */
    identical: '2つのファイルは中身がまったく同じです',
    /** Under it: what most likely happened, and what to do. */
    identicalHint: '同じファイルを2回選んだのかもしれません。',
    chooseAgain: 'ファイルを選び直す',
    /**
     * Files that are nothing but pictures (see FileReport.imageOnly): which, and
     * what that does to the list. Where one of them is, everything of the other
     * is listed as added or removed.
     */
    imageOnly: (files: { old: boolean; new: boolean }): string =>
      files.old && files.new
        ? '2つのPDFはどちらも画像だけで、文字も線も読み取れません。ページの見た目の違いだけを比べます'
        : files.old
          ? '旧のPDFは画像だけで、文字も線も読み取れません。新の文字と線は、すべて追加として並びます'
          : '新のPDFは画像だけで、文字も線も読み取れません。旧の文字と線は、すべて削除として並びます',
    /** The page numbers in each file (from 1); null where a file has no such page. */
    page: (old: number | null, now: number | null) =>
      old !== null && now !== null
        ? old === now
          ? `${now} ページ目`
          : `旧 ${old} → 新 ${now} ページ目`
        : old !== null
          ? `旧 ${old} ページ目`
          : `新 ${now} ページ目`,
    failed: '比較に失敗しました',
    /**
     * The files were compared the other way too, and marked there: those marks
     * are kept, to come back to (`way`: the short name of that way). Whether
     * they are in a record (JSON) yet: else they are lost with the page.
     */
    otherKept: (way: string, count: number, unsaved: boolean) =>
      `「${way}」で付けた確認状態とメモ（${count} 件）は残っています。上の「${way}」で戻れます` +
      (unsaved ? '。確認の記録（JSON）にはまだ保存していません' : ''),
    /** Flowing text: always shown above the list. */
    textOnly: '文章のみ比較しています。図・画像と、書式（取り消し線・下線・色など）の違いは検出しません',
    /** Flowing text was asked for, and one of the files has no text: it says why the switch shows 図面. */
    noText: '文字のないPDFは「文書」で比べられないため、「図面」で比べました',
    /**
     * Flowing text: pages that have no text to compare, and were not compared
     * (see textlessPages). These three name a few pages and how many more;
     * `all`: every one of them.
     */
    textless: (pages: SidePages, all = false): string =>
      `文字を読み取れないページは比べていません（${sides(pages, all)}）。文字が画像や図形になっているか、図だけのページです`,
    /** Page by page: pages whose text is drawn as shapes (see outlinedPages). */
    outlined: (pages: SidePages, all = false): string =>
      `${sides(pages, all)}は、文字が図形として描かれていて、文字として読み取れません。そこの文字の違いは、線の追加・削除として並びます`,
    /** Page by page: pages that are a picture of their text (see picturedPages). */
    pictured: (pages: SidePages, all = false): string =>
      [
        pages.old.length > 0 &&
          `${sides({ old: pages.old, new: [] }, all)}は画像になっていて、文字を読み取れません。新の対応するページの文字は、追加として並びます`,
        pages.new.length > 0 &&
          `${sides({ old: [], new: pages.new }, all)}は画像になっていて、文字を読み取れません。旧の対応するページの文字は、削除として並びます`,
      ]
        .filter(Boolean)
        .join('。'),
    /**
     * Page by page: pages whose lines have other widths or other dashes all
     * over (see repennedPages). What differs in the drawing itself is listed.
     */
    repenned: (pages: SidePages, widths: boolean, dashes: boolean, all = false): string =>
      `${sides(pages, all)}は、${[widths && '線の太さ', dashes && '破線の描き方'].filter(Boolean).join('と')}が全体に変わっています` +
      '（出力・印刷の設定の違いとみられます）。それだけが違う線は一覧に出していません',
    /** Page by page: pages where lines stop for a text in one version only (see throughTextPages), and at how many places… */
    throughText: (pages: SidePages, places: number, all = false): string =>
      `${sides(pages, all)}に、文字の手前で途切れるか、文字に重なって続くかだけが違う線が ${places} か所あります。同じ線なので、一覧に出していません`,
    /** …and right after what `repenned` says, where it is so on some of the same pages. */
    throughTextToo: (places: number): string => `。文字の手前で途切れるかどうかだけが違う線（${places} か所）も同じです`,
    timedOut: '違いが多すぎるため、時間内に比較できませんでした',
    /** The group of the list that headers and footers stand in. */
    wholeFile: 'ヘッダー・フッター',
    /** Page by page: the group of the list that the same changes on several pages stand in (see ChangeItem.repeats)… */
    repeated: '複数のページにある同じ変更',
    /** …and how many pages each of them is on, beside it. */
    repeatedPages: (count: number) => `${count} ページ`,
  },
  item: {
    changed: (oldValue: string, newValue: string) => `${oldValue} → ${newValue}`,
    /**
     * Page by page: text that reads the same and looks different (see
     * StyleChange). Not 「書式変更」: which way it changed is said as
     * shortly; `how` is one of the two below. The size is named, and the
     * change is a noun like 追加 and 移動: 「文字を縮小」 was read as a button,
     * 「文字が縮小」 as fewer letters, 「文字が小さく」 as too small to read.
     */
    restyled: (value: string, how: string) => `「${value}」${how}`,
    /** Which way, as a line of the list has room for (書式変更 where that is not known)… */
    restyledWay: (change: StyleChange | null): string =>
      change === null
        ? '書式変更'
        : [change.size && (change.size[1] < change.size[0] ? '文字サイズ縮小' : '文字サイズ拡大'), change.turn !== null && '回転']
            .filter(Boolean)
            .join('・'),
    /** …and where there is room, from what to what. */
    restyledTo,
    added: (value: string) => `「${value}」追加`,
    removed: (value: string) => `「${value}」削除`,
    moved: (value: string) => `「${value}」移動`,
    /** Page by page, a note that says what it said where it was, but is broken into lines or spaced otherwise. */
    relaid: (value: string) => `「${value}」レイアウト変更`,
    /** After text that moved or is laid out otherwise, where there is room: its words are the same. */
    sameWords: '（文言は同じ）',
    strokesAdded: (count: number | null) => `${strokes(count)} 追加`,
    strokesRemoved: (count: number | null) => `${strokes(count)} 削除`,
    strokesChanged: (count: number | null) => `${strokes(count)} 変更`,
    /** Lines in the place of others, of which there were not as many. */
    strokesReplaced: (was: number, now: number) => `線分 ${was} → ${now}本 変更`,
    strokesMoved: (count: number | null) => `${strokes(count)} 移動`,
    /** Page by page, a mark (記号) that the legend of the sheet explains, by what it is called there. */
    markAdded: (name: string) => `記号「${name}」追加`,
    markRemoved: (name: string) => `記号「${name}」削除`,
    markMoved: (name: string) => `記号「${name}」移動`,
    markChanged: (was: string, now: string) => `記号 ${was} → ${now}`,
    /** …that was turned where it stands (`how`: one of the two below, which way and, where there is room, how far). */
    markRedrawn: (name: string) => `記号「${name}」の描き方を変更`,
    markTurned: (name: string, how: string) => `記号「${name}」${how}`,
    turnedWay: ({ turn, flipped }: Pick<Known, 'turn' | 'flipped'>) => [flipped && '左右反転', turn && '回転'].filter(Boolean).join('・'),
    turnedTo,
    /** …and of which only what is written in it changed, or beside it: `text` says what. */
    markBy: (mark: string, text: string) => `${mark}（${text}）`,
    /** Page by page, a figure as a whole that stands elsewhere; and how large it is now, of what it was (percent; null: the same). */
    figureMoved: (percent: number | null) =>
      percent === null ? '図の移動' : `図の移動・${percent > 100 ? '拡大' : '縮小'} ${percent}%`,
    pageAdded: 'ページ追加',
    pageRemoved: 'ページ削除',
    unexplained: '未説明の差分',
    /** Flowing text: stands between the changes of one sentence, which are one item. */
    separator: ' ／ ',
    header: (text: string) => `ヘッダー：${text}`,
    footer: (text: string) => `フッター：${text}`,
    /** Flowing text: the items of a list were numbered anew, from these to those… */
    renumbered: (oldValue: string, newValue: string) => `番号 ${oldValue} → ${newValue}`,
    /** …this many of them. */
    places: (count: number) => `（${count}か所）`,
    /** Flowing text: a sentence that changed in too many places to list them; `value` is the new sentence. */
    sentence: (value: string, count: number) => `「${value}」を${count}か所変更`,
    /** Flowing text: text that moved and was changed a little on the way; `changes` says what changed. */
    movedChanged: (value: string, changes: string) => `「${value}」移動（${changes}）`,
    /** …where that is too long for the line. */
    changedPlaces: (count: number) => `${count}か所変更`,
    /**
     * A table: what changed in a cell (`text`), after where it is (`where`):
     * the names of its row and column (cellAt), or of its row alone where
     * several of its cells changed, each a cellPart.
     */
    inTable: (where: string, text: string) => `${where}：${text}`,
    cellAt: (row: string, column: string) => `${row}・${column}`,
    cellPart: (column: string, text: string) => `${column} ${text}`,
    /** The cells at the top of a table that name its columns, as `where`. */
    tableHead: '見出し',
    /** A whole row of a table, its cells one after the other; a whole column, by its name. */
    rowAdded: (values: string) => `行追加：${values}`,
    rowRemoved: (values: string) => `行削除：${values}`,
    columnAdded: (name: string) => `列追加：${name}`,
    columnRemoved: (name: string) => `列削除：${name}`,
    /**
     * Page by page, a whole table, by its title: put in, taken out, moved as
     * it was, or its rows and columns set otherwise…
     */
    tableAdded: (name: string) => `表「${name}」追加`,
    tableRemoved: (name: string) => `表「${name}」削除`,
    tableMoved: (name: string) => `表「${name}」移動`,
    tableRelaid: (name: string) => `表「${name}」レイアウト変更`,
    /** …or many of its cells set in another type (`how`: see restyled). */
    tableRestyled: (name: string, how: string) => `表「${name}」${how}`,
    /** After one that moved or is laid out otherwise, where there is room: it says what it said… */
    sameContents: '（内容は同じ）',
    /** …or its cells changed as well (or the words of a note), and are items of their own. */
    contentsApart: '（内容の変更は別の項目）',
  },
  /** Page by page: what a sheet is called on its own paper (see sheetText). */
  sheet: {
    /** A page of the list with what its sheet is called, which people go by: 「A-04 1階平面図（3 ページ目）」. */
    called: (page: string, sheet: string) => `${sheet}（${page}）`,
    /** The number printed on a page that has no title block, where it is another than the page has in its file. */
    printed: (page: string) => `紙面のページ番号 ${page}`,
    /** Over a picture of the old or the new sheet: which of the two, and what it is called. */
    side: (side: string, sheet: string) => `${side}　${sheet}`,
    /** The sheets the same change on several pages is on, by number or title; `total`: how many there are, where only the first are named. */
    several: (names: string[], total: number | null) => `図面：${names.join('・')}${total === null ? '' : ` など ${total} 枚`}`,
    /** The same of pages without a title block: the numbers printed on them. */
    printedOn: (names: string[], total: number | null) => `紙面のページ番号 ${names.join('・')}${total === null ? '' : ` など ${total} ページ`}`,
  },
  /** Page by page: where on its sheet an item is (see whereText). */
  where: {
    /** In the title block, and which word of it stands there (縮尺, DATE), if one does. */
    block: (head: string | null) => (head === null ? '表題欄' : `表題欄「${head}」`),
    /** Outside of the frame of the sheet, and on which side: the file it was plotted from, and when. */
    outside: (part: Where['part']) => `図枠の外${partOf(part, PARTS) && `（${partOf(part, PARTS)}）`}`,
    pageNumber: 'ページ番号',
    /** In a figure that has a title: 「1階平面図 X2–X3・Y0通り」. */
    inFigure: (figure: string, spot: string) => `${figure} ${spot}`,
    /** The title of a figure itself, or the scale that is written with it. */
    title: (figure: string) => `${figure}（図名）`,
    /**
     * Axes of a plan, those that run one way and those that run the other: how
     * people on a site tell a place. `outside`: it is beyond these, the last on
     * that side. And what is written near it, or how far up it is, or nothing.
     */
    axes: (within: readonly string[], outside: readonly string[], { near, part }: { near: string; part: string }) => {
      const at = [within.length > 0 && `${within.join('・')}通り`, outside.length > 0 && `${outside.join('・')}通りの外側`];
      return `${at.filter(Boolean).join('・')}${near}${part && ` ${part}`}`;
    },
    /** The field of the frame of the sheet, 区域 in JIS Z 8311; and what is written near it, or nothing. */
    field: (name: string, near: string) => [`区域${name}`, near].filter(Boolean).join('・'),
    near: (label: string) => `「${label}」付近`,
    /** A clause of a note, after the heading of that. */
    clause: (section: string, number: string) => `${section} ${number}`,
    /** …by the number it had in the old file, where it was taken out. */
    old: (clause: string) => `${clause}（旧）`,
    part: (part: Where['part']) => partOf(part, PARTS),
    partOfPage: (part: Where['part']) => (partOf(part, PARTS) ? `ページ${partOf(part, PARTS)}` : ''),
  },
  /**
   * The verdicts. Not 承認／却下: the one read as a superior's approval, the
   * other as "the document is wrong" where only something is to be done
   * (a check, a guide brought up to date). 誤検出 for what did not change.
   */
  review: {
    unreviewed: '未確認',
    approved: '問題なし',
    rejected: '要対応',
    dismissed: '誤検出',
  } satisfies Record<ReviewStatus, string>,
  detail: {
    /** Over the two pictures of the item under the page: what can be done with them. */
    lookCloser: 'ホイールで拡大・縮小、ドラッグで移動、ダブルクリックで元に戻ります',
    /** Button over them once they were zoomed or dragged. */
    lookReset: '元の表示に戻す',
    /** In the bar while nothing is selected. */
    empty: '一覧の項目か、ページ上の印を選ぶと、ここで確認できます',
    note: 'メモ',
    /** In the empty note of a rejected item, which stays in sight for it. */
    noteRejected: 'メモ（対応すること）',
    /**
     * Right after 要対応, in a box of its own that has the cursor: what is to
     * be done can be written now, or not. Which item it is for is said first.
     */
    askTitle: (number: number | undefined) =>
      `${number === undefined ? '' : `#${number} を`}要対応にしました。対応することを書いておけます（書かなくても可）`,
    /**
     * Its two ways on: with what was written (Enter), and without it (Esc).
     * Where there was a note before, that one stays: 「メモなしで」 was read
     * as taking it out.
     */
    askNext: '次へ',
    askSkip: 'メモなしで次へ',
    askKeep: '元のメモのまま次へ',
    /** Over each verdict's button: what it means; pressed, how to take it back. */
    verdictHint: {
      approved: 'この変更は問題ない',
      rejected: 'この変更には対応が要る（直す、確かめる、知らせるなど）。何をするかはメモに書けます',
      dismissed: '実際には変わっていない（道具の誤検出）',
    },
    /** After the hint of the button pressed. A click: its key, pressed again, gives the same verdict again. */
    verdictPressed: '。もう一度クリックすると未確認に戻ります（キーは U）',
    /** The button that folds the bar under the drawing down to one line, and opens it again. */
    /** What folds away is named: 「詳細」 was read as the enlarged pictures only, not the note. */
    fold: '切り抜きとメモをたたむ',
    unfold: '切り抜きとメモを表示',
    /** On the button, what it is for: room for the page and the list. */
    foldHint: '切り抜きとメモ欄をしまって 1 行にし、ページと一覧を広くします。メモは消えません',
    unfoldHint: '選んだ項目の切り抜きとメモ欄を出します',
    /**
     * Opens, over the drawing, what the line under it cuts short: the whole
     * of the old and the new text, each change on a line, the sentence it is in.
     */
    whole: '全文',
    wholeTitle: (number: number | undefined) => (number === undefined ? '全文' : `#${number} の全文`),
    /** Text that moved with the same words: one text for both. */
    wholeSame: '旧・新（文言は同じ）',
    wholePlaces: (count: number) => `変更箇所（${count}）`,
    /** A row of a table put in or taken out: its cells, a line each, each after its column. */
    wholeCells: (count: number) => `行のセル（${count}）`,
    /** …and of a column, each after its row. */
    wholeColumnCells: (count: number) => `列のセル（${count}）`,
    cell: (name: string, value: string) => `${name}：${value}`,
    wholeContext: '前後の文',
    /** A table: where in it the item is, a line each for its title, row and column. */
    wholeTable: '表の中の位置',
    /** A whole table: over its title. */
    tableTitle: '表の題名',
    tableName: (caption: string) => `表：${caption}`,
    tableRow: (row: string) => `行：${row}`,
    tableColumn: (column: string) => `列：${column}`,
    close: '閉じる',
    /** Page by page: the pages of each file that the same change on several pages is on. */
    repeated: (count: number, pages: SidePages) => `同じ変更が ${count} ページにあります：${sides(pages)}`,
  },
  /**
   * Several items marked in one go: what those still open come to, by what
   * changed (the summary, under the drawing while nothing is selected);
   * those picked; and the ways to pick them.
   */
  several: {
    /**
     * Over the changes among the items still open; `shown`: of those a narrowed list has.
     * `apart`: they are one kind only by count (lines, pages), each a change of its own.
     */
    open: (count: number, kinds: number, shown: boolean, apart: boolean): string =>
      `${shown ? '表示中の' : ''}未確認 ${count} 件` +
      (kinds > 1 ? `の内訳：${kinds} 種類の変更` : apart ? 'は同じ種類ですが、内容は 1 件ずつ違います' : 'は、すべて同じ種類の変更です'),
    /** Beside it: what they are listed for. */
    openHint: '選ぶと、同じ変更をまとめて確認できます',
    /** Over the changes among the items picked. Not 「変更は 1 種類」: that was read as one that differs. */
    picked: (count: number, kinds: number, apart: boolean): string =>
      kinds > 1
        ? `選んだ ${count} 件の内訳：${kinds} 種類の変更`
        : apart
          ? `選んだ ${count} 件は同じ種類ですが、内容は 1 件ずつ違います`
          : `選んだ ${count} 件は、すべて同じ種類の変更です`,
    /** After a change that is several lines, pages or unexplained places: they are counted together, not the same. */
    apart: '（内容は 1 件ずつ違います）',
    /** At the end of each change: how many items say it. */
    count: (count: number) => `${count} 件`,
    /** After the last one, where there are too many to list at once: a button that lists them all. */
    more: (kinds: number) => `ほか ${kinds} 種類を表示`,
    /** What pressing a change does: in the summary, with several items and with one; among those picked. */
    pickHint: (count: number) => `この変更 ${count} 件をまとめて選びます`,
    showHint: 'この項目を表示します',
    stepHint: '押すたびに、この変更の項目を 1 件ずつページに表示します',
    /** Beside a change of those picked: its items are not to be marked with the others. */
    drop: '外す',
    dropHint: 'この変更を選択から外します',
    selected: (count: number) => `${count} 件を選択中`,
    clear: '選択をやめる',
    /** Of the items asked for at once, those reviewed before were not picked. */
    left: (count: number) => `確認済みの ${count} 件は選んでいません`,
    /** Under an item: a button that picks all the items still open that say the same change. */
    same: (count: number) => `同じ変更 ${count} 件をまとめて選ぶ`,
    /** Under an item that is looked at by itself while others are picked, and the button back to those. */
    others: (count: number) => `ほかに ${count} 件を選択中`,
    back: '選択に戻る',
    /** Over an item: a button back to the summary. */
    summary: '内訳に戻る',
    summaryHint: '未確認の項目の内訳（同じ変更ごとの件数）に戻ります',
    /** The box at the left of a line of the list. */
    tick: '選んで、まとめて確認',
    /**
     * A button for a group of the list, or for all it shows: picks those not
     * reviewed yet (`some`: others are, and are left out); where none is
     * left, all of them. 「未確認 164 件を選ぶ」 over the 164 items of a page
     * was not read as about the page.
     */
    pick: (count: number, some: boolean) => `${some ? '未確認' : 'この'} ${count} 件を選ぶ`,
    /** What it does; `group`: the name of the group, null for all that is shown. */
    pickThese: (group: string | null) => `${group === null ? '表示中の項目' : `「${group}」の項目`}をまとめて選んで、一度に確認できます`,
    /** …once they are picked. */
    letGo: '選択から外す',
    verdictHint: (count: number, status: string) => `${count} 件すべてを「${status}」にします`,
    /** In the empty note. `after`: they have notes that differ, which what is written now does not take the place of. */
    note: (count: number, after: boolean) => (after ? 'メモ（今あるメモの後に付く）' : `メモ（${count} 件すべてに付く）`),
    askTitle: (count: number, after: boolean) =>
      `${count} 件を要対応にしました。対応することを書いておけます` +
      `（${count} 件すべてに${after ? '、今あるメモの後に' : ''}付きます。書かなくても可）`,
    /** Said over the drawing once several were marked, with a button that takes it back. */
    said: (count: number, status: string) => `${count} 件を「${status}」にしました`,
    undoHint: (status: string, count: number, keys: string) => `${count} 件の「${status}」を取り消します（${keys}）`,
    fold: '内訳をたたむ',
    unfold: '内訳を表示',
    /** …with several picked: 「内訳を表示」 was read as the one of all that is open. */
    selection: { fold: '選んだ変更とメモをたたむ', unfold: '選んだ変更とメモを表示' },
  },
  export: {
    button: '出力',
    /**
     * Each says what it is for: the list is for people; the record to go on
     * with the review another time (see resume), and for programs.
     */
    json: '確認の記録（JSON・あとで続きから確認するため）',
    csv: '一覧（CSV・Excel用）',
    /**
     * Where the list leaves some out (narrowed, or 移動のみ folded): those
     * shown, or all of them; `moved`, how many of all are 移動のみ folded away.
     * The two differ from their first word.
     */
    csvShown: (count: number) => `表示中の ${count} 件の一覧（CSV・Excel用）`,
    csvAll: (count: number, moved: number) =>
      moved > 0
        ? `すべての ${count} 件の一覧（CSV・Excel用、移動のみ ${moved} 件を含む）`
        : `すべての ${count} 件の一覧（CSV・Excel用）`,
    /** Without extension: how they were compared (`way`, the short name of the option) and the names of the two files. */
    fileName: (oldName: string, newName: string, way: string) => `差分_${way}_${stems(oldName, newName)}`,
    /** After the name of a CSV of what is shown only: narrowed, or only without 移動のみ, as the list is to begin with. */
    shownSuffix: (narrowed: boolean): string => (narrowed ? '_絞り込み' : '_移動のみを除く'),
  },
  /** What the tool writes of a change by itself (see core/draft.ts), in Japanese whatever the page is in where the sheets are. */
  draft: {
    none: 'なし',
    there: 'あり',
    valueChanged: '数値を変更',
    textChanged: '文字を変更',
    noteChanged: '注記を変更',
    cellChanged: (row, column) => (row === '' && column === '' ? '表の内容を変更' : `表の「${[row, column].filter(Boolean).join('・')}」を変更`),
    headChanged: '表の見出しを変更',
    renumbered: '番号を変更',
    added: (text) => (text === null ? '注記を追加' : `「${text}」を追加`),
    removed: (text) => (text === null ? '注記を削除' : `「${text}」を削除`),
    moved: (text) => (text === null ? '注記の位置を変更' : `「${text}」の位置を変更`),
    movedChanged: '注記の位置と文言を変更',
    relaid: (text) => `${text === null ? '注記' : `「${text}」`}の改行・字間を変更`,
    sameWords: '（文言は同じ）',
    resized: (text) => `${text === null ? '注記' : `「${text}」`}の文字サイズを変更`,
    turned: (text) => `${text === null ? '注記' : `「${text}」`}の向きを変更`,
    points: (size) => `${size} pt`,
    degrees: (turn) => `${turn > 0 ? '右' : '左'}に ${Math.abs(turn)}° 回転`,
    asBefore: '元の向き',
    table: {
      added: (name) => `表${name && `「${name}」`}を追加`,
      removed: (name) => `表${name && `「${name}」`}を削除`,
      moved: (name) => `表${name && `「${name}」`}の位置を変更`,
      relaid: (name) => `表${name && `「${name}」`}のレイアウトを変更`,
      changed: (name) => `表${name && `「${name}」`}の文字の大きさ・向きを変更`,
    },
    row: { added: (name) => `表の行${name && `「${name}」`}を追加`, removed: (name) => `表の行${name && `「${name}」`}を削除`, moved: (name) => `表の行${name && `「${name}」`}の位置を変更` },
    column: { added: (name) => `表の列${name && `「${name}」`}を追加`, removed: (name) => `表の列${name && `「${name}」`}を削除`, moved: (name) => `表の列${name && `「${name}」`}の位置を変更` },
    sheetAdded: (name) => `図面${name && `「${name}」`}を追加`,
    sheetRemoved: (name) => `図面${name && `「${name}」`}を削除`,
    figureMoved: '図の配置を変更',
    figureResized: '図の大きさを変更',
    percent: (scale) => `${Math.round(scale * 100)}%`,
    oldPlace: '元の位置',
    away: (way) => `元の位置から${wayText(way, ['右へ', '左へ', '下へ', '上へ'], '、')}（紙面上）`,
    markChanged: '記号を変更',
    markAdded: '記号を追加',
    markRemoved: '記号を削除',
    markMoved: (mark) => `「${mark}」の記号の位置を変更`,
    markTurned: (mark) => `「${mark}」の記号の向きを変更`,
    flipped: '左右反転',
    andInside: (text) => `${text}（記号の中の線も変更）`,
    shapeMoved: '図形の位置を変更',
    leaderMoved: (note) => `注記「${note}」の引出線を変更`,
    leaderAdded: (note) => `注記「${note}」の引出線を追加`,
    leaderRemoved: (note) => `注記「${note}」の引出線を削除`,
    toOldNote: '注記の元の位置から引き出し',
    toNewNote: '注記の移動先から引き出し',
    dashed: '破線',
    solid: '実線',
    dashesChanged: '線種を変更',
    widthChanged: '線の太さを変更',
    width: (mm) => `${mm.toFixed(2)} mm`,
    cells: '／',
    separator: ' ／ ',
    cell: (column, value) => `${column}：${value}`,
  } satisfies DraftWords as DraftWords,
  /** Letting an AI service, with a key of one's own, say in words what each change is. */
  ai: {
    /** In the top bar; and while it is at work. */
    button: '文を下書き',
    working: (done: number, total: number) => `AI ${done}/${total}`,
    hint: '変更ごとに「変更内容」「変更前」「変更後」の文を下書きします（任意）',
    title: '変更内容の文を下書きする',
    lead: '変更ごとに「変更内容」「変更前」「変更後」の文を作ります。文は後から直せます。この機能を使わなくても、比較や出力はすべて使えます。',
    /** What the tool writes by itself, page by page; `shown`: only what the list shows of all there are. */
    own: {
      title: 'ツールで下書き',
      what: '文字や数値の変更、位置の移動、図面の凡例にある記号の変更は、ツールだけで書けます。何も送信せず、料金もかかりません。',
      write: (count: number, shown: boolean) => `${shown ? '表示中の ' : ''}${count} 件を書く`,
      wrote: (count: number) => `${count} 件の文を書きました`,
      nothing: 'ツールだけで書ける変更はありません',
      done: 'ツールだけで書ける変更は、もう残っていません',
    },
    /** …and what is left to an AI, or all of it. */
    rest: {
      title: '残りを AI で下書き（任意）',
      nothing: 'AI に頼む変更は残っていません。',
      all: 'ツールで書ける分も AI に書かせる',
    },
    url: 'AI サービスの URL',
    /** The end of an example, and that there is a list. */
    urlHint: '候補から選ぶか、サービスの説明にある API の URL を貼り付けてください',
    key: 'API キー',
    keyHint: '保存しません。ページを閉じるか再読み込みすると消えます',
    model: 'モデル',
    modelHint: '画像を読めるモデルを指定してください',
    load: '一覧を読み込む',
    loading: '読み込み中…',
    loaded: (count: number, pictures: boolean) => `${count} 件の候補から選べます${pictures ? '。画像を読めるモデルを選んでください' : ''}`,
    /** What goes out, and where to (`host`; null until an address is there); of running text, no pictures. */
    sends: (host: string | null, pictures: boolean) =>
      `「開始」を押すと、${pictures ? '変更箇所の画像（旧・新）と文字、位置、図番・図名' : '変更箇所の文字、その前後の文、位置'}を${host === null ? '上の URL のサービス' : ` ${host} `}に送信します。PDF ファイルそのものは送信しません。料金は、そのサービスとの契約に応じてかかります。`,
    /** How many will be written: all there are, those a narrowed list shows, those not written yet, or those the tool cannot write. */
    scope: (count: number, which: 'all' | 'shown' | 'rest' | 'left') =>
      count === 0
        ? '対象の変更がありません'
        : `${{ all: '', shown: '一覧に表示中の ', rest: 'まだ文のない ', left: 'ツールで書けない ' }[which]}${count} 件が対象です（「誤検出」は除きます）`,
    /** Changes that are the same are asked about once. */
    once: (count: number) => `。同じ変更はまとめるので、AI に聞くのは ${count} 件分です`,
    again: (count: number) => `すでに文のある ${count} 件も書き直す（手で直した文も上書きします）`,
    left: (most: number, left: number) => `1 回に ${most} 件までです。残りの ${left} 件は、終わった後にもう一度「開始」を押すと続けられます`,
    start: '開始',
    stop: '中止',
    close: '閉じる',
    progress: (done: number, total: number) => `${total} 件中 ${done} 件が終わりました。このウィンドウを閉じても続きます`,
    ended: (written: number, unsure: number, failed: number) =>
      written === 0
        ? '文を作成できませんでした'
        : `${written} 件の文を下書きしました` +
          (unsure > 0 ? `。うち ${unsure} 件は要確認です（一覧で「?」が付いています）` : '') +
          (failed > 0 ? `。残りの ${failed} 件は作成できませんでした` : ''),
    aborted: (written: number) => (written === 0 ? '中止しました' : `中止しました。作成済みの ${written} 件は残っています`),
    /** What is said over the drawing where the window is closed by then, and the button to open it. */
    details: '詳細',
    /** What is wrong with the address. */
    faults: {
      empty: 'URL を入力してください',
      invalid: 'URL の形式が正しくありません',
      insecure: 'http:// ではキーが暗号化されずに送られるため使えません（このパソコンの localhost は使えます）',
    } satisfies Record<AddressFault, string>,
    needsKey: 'API キーを入力してください',
    needsModel: 'モデルを入力してください',
    /** Why it was not answered… */
    failures: {
      key: 'API キーが認められませんでした。キーと、その権限を確認してください',
      credit: '残高または利用枠が足りません。サービス側の契約を確認してください',
      missing: 'URL またはモデル名が見つかりません。両方を確認してください',
      network: '接続できませんでした。URL とネットワークを確認してください。ブラウザからの利用を許可していないサービスでは使えません',
      busy: 'サービスが混み合っているか、回数の制限に達しました。しばらくしてからもう一度お試しください',
      timeout: '時間内に回答がありませんでした',
      refused: 'サービスが回答を断りました',
      cut: '回答が途中で切れました。別のモデルをお試しください',
      other: 'サービスがエラーを返しました。画像を読めるモデルかどうかも確認してください',
    } satisfies Record<FailReason, string>,
    /** …and what the service itself says of it. */
    says: (detail: string) => `サービスからの説明：${detail}`,
    noModels: 'モデルの一覧を読み込めませんでした。モデル名を直接入力してください',
    /** Under the pictures of a change: the three, each beside its box, and who wrote them. */
    fields: { what: '変更内容', before: '変更前', after: '変更後' },
    by: { tool: 'ツールの下書き', ai: 'AI の下書き', unsure: 'AI の下書き・要確認', person: '手入力' } satisfies Record<HistoryText['by'], string>,
    byHint: '出力した CSV の「記入」の列にも出ます',
  },
  /**
   * Going on with a review: the data (JSON) exported last time, put in with
   * the same two PDFs. `name` is the name of that file.
   */
  resume: {
    /** On the empty page, once it is read: what to put in with it. */
    waiting: (name: string, old: string, now: string) =>
      `${name} を読み込みました。同じ2つのPDF（旧 ${old}、新 ${now}）を入れると、比べ終わったところで確認状態とメモが戻ります`,
    /** `applied` items got their marks back, `written` their text for the change history; the changes of `missing` more were not found. */
    applied: (name: string, applied: number, written: number, missing: number) =>
      (applied === 0 && written === 0 && missing === 0
        ? `${name} には、確認状態もメモもありませんでした`
        : applied === 0 && written > 0
          ? `${name} から ${written} 件の変更内容の文を戻しました`
          : `${name} から ${applied} 件の確認状態とメモ${written > 0 ? `、${written} 件の変更内容の文` : ''}を戻しました`) +
      (missing > 0 ? `。${missing} 件は、同じ変更が見つからないため戻していません` : ''),
    /** …and the files were compared as in the record, not as they look (short name of the option). */
    switched: (way: string) => `記録に合わせて「${way}」で比べています`,
    /** On the empty page, once it is read: the files will be compared as in the record. */
    switchedTo: (way: string) => `記録に合わせて「${way}」で比べます`,
    otherFiles: (name: string) => `${name} は別のファイルを比べた記録です。確認状態とメモは戻していません`,
    reversed: (name: string) => `${name} は旧と新を逆にして比べた記録です。入れ替えると、確認状態とメモが戻ります`,
    otherMode: (name: string, way: string) =>
      `${name} は「${way}」で比べた記録です。「${way}」で比べ直すと、確認状態とメモが戻ります`,
    notRecord: (name: string) => `${name} は、この道具が出力した確認の記録（JSON）ではありません`,
    several: '確認の記録（JSON）は1つだけ選んでください',
  },
  /** ⌘F, Ctrl+F: words looked for on the pages of both files, changed or not. */
  find: {
    placeholder: 'ページの中の文字を探す',
    sides: 'どちらのファイルか',
    previous: '前へ',
    next: '次へ',
    close: '閉じる',
    none: '新旧どちらにもありません',
    /** Pages that have no text to look in; none in at most one of the files. */
    textless: (old: number, now: number) =>
      `スキャンなど、文字データのないページの中は探せません（${[old > 0 && `旧に ${old}ページ`, now > 0 && `新に ${now}ページ`].filter(Boolean).join('、')}）`,
  },
  newComparison: {
    button: '新しい比較',
    /** Asked first when there are marks not saved in a record (JSON). */
    discards: '確認の記録（JSON）に保存していない確認状態やメモなどは失われます。新しい比較を始めますか？',
    /** PDFs were dropped on the result page: asked before it is left for them; what is lost then, and the two answers. */
    withDropped: (count: number): string => (count === 1 ? 'このPDFで新しい比較を始めますか？今の結果は閉じます。もう1つは次の画面で選べます' : 'この2つのPDFで新しい比較を始めますか？今の結果は閉じます'),
    lost: '確認の記録（JSON）に保存していない確認状態やメモなどは失われます。',
    start: '始める',
    stay: '今の結果に戻る',
  },
  csv: {
    header: ['番号', '旧ページ', '新ページ', '種別', '旧', '新', '状態', 'メモ'] satisfies CsvLabels['header'],
    kind: {
      added: '追加',
      removed: '削除',
      changed: '変更',
      moved: '移動のみ',
      unexplained: '未説明',
    } satisfies Record<ChangeKind, string>,
    /** Page by page: the columns that say which sheet a change is on, there where a title block says it: its number and its title… */
    sheet: ['図番', '図名'] satisfies CsvLabels['sheet'],
    /** …and, of pages without a title block, the number printed on the page in each file. */
    printed: ['旧の紙面ページ番号', '新の紙面ページ番号'] satisfies CsvLabels['printed'],
    /** Page by page: the column that says where on its sheet a change is (the words for that: see `where`). */
    place: '位置',
    strokes,
    mark: (name: string) => `記号「${name}」`,
    markTurned: turnedTo,
    figure: (lines: number, texts: number) => `図（線分 ${lines}本${texts > 0 ? `、文字 ${texts}件` : ''}）`,
    figureScaled: (percent: number) => `図の大きさ ${percent}%`,
    page: 'ページ',
    movedText: '移動',
    /** Page by page: a note or a table that moved, or is laid out otherwise, and says something else too (see item.contentsApart). */
    apart: (kind: string) => `${kind}（内容の変更は別の行）`,
    /** Page by page: text that is the same, drawn at another size or angle; and from what to what, in the column of `changes`. */
    restyled: '書式変更',
    restyledTo,
    /** Flowing text: text that moved and was changed a little on the way. */
    movedChanged: '移動・変更',
    /** Flowing text: the items of a list that were numbered anew. */
    renumbered: '番号変更',
    inHeader: (kind: string) => `ヘッダー ${kind}`,
    inFooter: (kind: string) => `フッター ${kind}`,
    /** The kind of a change to cells of a table, a whole row, a whole column. */
    inTable: (kind: string) => `表 ${kind}`,
    tableRow: (kind: string) => `表の行 ${kind}`,
    tableColumn: (kind: string) => `表の列 ${kind}`,
    /** Page by page: …to all of a table at once; and one whose rows and columns are only set otherwise. */
    wholeTable: (kind: string) => `表全体 ${kind}`,
    relaid: 'レイアウト変更',
    /** The headings of the columns of where in a table a change is, and what the row's says for a cell of its header. */
    tableNames: ['表', '行', '列'] satisfies CsvLabels['tableNames'],
    tableHead: '見出し',
    /** The columns of the change history (see `ai`), and who wrote it. */
    history: ['変更内容', '変更前', '変更後', '記入'] satisfies CsvLabels['history'],
    writtenBy: { tool: 'ツール', ai: 'AI', unsure: 'AI（要確認）', person: '手入力' } satisfies CsvLabels['writtenBy'],
    several: (kind: string, count: number) => `${kind}（${count}か所）`,
    /** The column that says what changed in a whole sentence, in text that moved, or in the look of text that reads the same. */
    changes: '変更箇所',
    /** Flowing text: the column with the sentence a change is in. */
    context: '前後の文',
    /** Page by page: the pages the same change on several pages is on, in runs such as 「1–43」. */
    pageRuns: (runs: string[]) => runs.join('・'),
    part: {
      changed: (oldValue: string, newValue: string) => `${oldValue} → ${newValue}`,
      added: (value: string) => `「${value}」追加`,
      removed: (value: string) => `「${value}」削除`,
    },
  },
};

export type Messages = typeof ja;
