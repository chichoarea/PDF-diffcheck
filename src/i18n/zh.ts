import { wayText } from '../core/draft';
import { pageRuns, type Known, type SidePages, type StyleChange } from '../core/report';
import { partOf, stems, type Messages } from './ja';

const day = (iso: string) => new Date(iso).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
/** Pages of each file for a note: 「旧版第 2–34 页，新版第 3、8、15 页等 7 页」; `all`: every one of them. */
const sides = (pages: SidePages, all = false) =>
  (['old', 'new'] as const)
    .filter((side) => pages[side].length > 0)
    .map((side) => {
      const { runs, more } = pageRuns(pages[side], all ? Infinity : 4);
      const named = runs.map(([first, last]) => (first === last ? `${first + 1}` : `${first + 1}–${last + 1}`)).join('、');
      return `${side === 'old' ? '旧版' : '新版'}第 ${named} 页${more > 0 ? `等 ${pages[side].length} 页` : ''}`;
    })
    .join('，');
const PARTS = [
  ['左上', '上部', '右上'],
  ['左侧', '中部', '右侧'],
  ['左下', '下部', '右下'],
];
const strokes = (count: number | null) => (count === null ? '线段' : `线段 ${count} 条`);
/** What changed in the look of a text, from what to what: “字号 11 → 10.6 磅，顺时针转 90°”. */
const restyledTo = ({ size, turn }: StyleChange) =>
  [
    size && `字号 ${size[0]}\u00a0→\u00a0${size[1]}\u00a0磅`,
    turn !== null && `${Math.abs(turn) === 180 ? '' : turn > 0 ? '顺时针' : '逆时针'}转 ${Math.abs(turn)}°`,
  ]
    .filter(Boolean)
    .join('，');

const turnedTo = ({ turn, flipped }: Pick<Known, 'turn' | 'flipped'>) =>
  [flipped && '左右镜像', turn && `${turn === 180 ? '' : turn > 0 ? '顺时针' : '逆时针'}转 ${Math.abs(turn)}°`].filter(Boolean).join('并');

/** Simplified Chinese. */
export const zh: Messages = {
  appTitle: 'PDF 新旧对比工具',
  language: {
    label: '语言',
  },
  drop: {
    prompt: '拖入旧版和新版的 PDF',
    tooMany: (free) => (free === 1 ? '只能再选一个' : '请只选要比较的两个 PDF'),
    pick: '选择文件',
    resumeHint: '如有上次导出的确认记录（JSON），和 PDF 一起拖入即可继续确认',
    kinds: '图纸还是文档由工具自动判断，判断不了时会让你选',
    kindsNote: '文档只比较文字（不比较图形、图像和格式）。按图纸还是按文档比，在结果页可以随时切换',
    privacy: '文件仅在浏览器本地处理，不会上传',
    repository: 'GitHub 仓库',
  },
  ask: {
    question: '没能自动判断是图纸还是文档。按哪一种比？',
    as: { fixed: '按图纸、幻灯片、表单比', flow: '按文档、报告、合同比' },
    later: '比完以后也可以在上方的「图纸｜文档」切换',
  },
  mode: {
    label: '比较方式',
    options: {
      fixed: {
        title: '图纸、幻灯片、表单',
        hint: '每页版面固定',
        compares: '逐页比较文字、线条和图像',
        short: '图纸',
      },
      flow: {
        title: '报告、合同、说明书',
        hint: '增删文字后会重新换行、分页',
        compares: '只比较文字，不比较图形、图像和格式',
        short: '文档',
      },
    },
    described: (title, hint) => `${title}（${hint}）`,
  },
  slot: {
    old: '旧',
    new: '新',
    swap: '交换旧版和新版',
    swapDiscards: '没有存进确认记录（JSON）的确认状态、备注等会丢失。要交换吗？',
    loading: '读取中…',
    pageCount: (n) => `${n} 页`,
    empty: (side) => `拖入${side === 'old' ? '旧版' : '新版'} PDF`,
    remove: '移除这个文件',
  },
  openFailure: {
    encrypted: '有密码保护，无法打开。请选择去掉密码的 PDF',
    corrupt: '无法作为 PDF 读取（文件已损坏，或者不是 PDF）',
    unknown: '读取失败',
  },
  page: {
    previous: '上一页',
    next: '下一页',
    of: (total) => `/ ${total}`,
    number: '页码',
    numberOld: '旧版的页码',
    numberNew: '新版的页码',
  },
  view: {
    single: '单页',
    side: '并排',
    overlay: '叠加',
    noOverlay: '按「文档」比较时不可用',
    overlayHint: {
      usual: '只在旧版里的是红色，只在新版里的是绿色，两边都有的是灰色',
      support: '只在旧版里的是红色，只在新版里的是蓝色，两边都有的是灰色',
    },
    legend: { oldOnly: '仅旧版', newOnly: '仅新版', both: '两版都有' },
    holdSpace: '按住空格看旧版',
    spaceOnlySingle: '按住空格看旧版，只在“单页”下有效',
    turnedForOld: '要看旧版里的字，已切到“并排”',
    toSingle: '切到单页',
    together: '一起滚动',
    togetherHint: '滚动一边，另一边也跟到同一段文字。取消勾选后，两边分开滚动',
    paging: {
      label: '页面显示方式',
      options: {
        continuous: { name: '连续滚动', hint: '各页上下相连，可以一直往下滚' },
        single: { name: '一次一页', hint: '滚到页尾会先停住，再滚一下才翻到下一页。收藏现在的网址，下次打开也是这样' },
      },
    },
    fit: '整页',
    fitHint: '显示整页（双击页面也一样）',
    inColour: '显示原色',
    inGrey: '显示灰色',
    greyHint: '为了看清改动的颜色，页面用灰色显示。下面旧、新两张图保持原色',
  },
  progress: (done, total) => `${done} / ${total} 页`,
  list: {
    changes: { fixed: '新增、删除、变更', flow: '新增、删除、变更、移动' },
    unexplained: '未解释',
    moved: '仅移动',
    unexplainedHint: '看上去不一样，但没有找到对应的文字或线条改动的地方。点一下，清单里只列这些',
    unexplainedNote: '未解释：看上去不一样，但没有找到对应的文字或线条改动的地方（例如图片或填充变了）',
    movedHint: '内容相同，只是位置（整张图还有大小）变了。点一下，在清单和页面上显示',
    movedAndChanged: (count) => `移动了、字也改了的 ${count} 项，「变更」和「移动」里都算了`,
    search: '搜索清单和备注（#12 按编号）',
    kinds: '按类型筛选',
    /** The button for the items where a number changed, and what it does. */
    numbers: '数字',
    numbersHint: '只显示数字有变化的项（不含编号顺延）',
    /** The box to tick beside the kinds, for the colours of eyes weak in red and green (see PaletteSwitch), and what it does. */
    support: '色弱模式',
    supportHint: '换成红绿色弱也容易分辨的配色：新增为蓝色，查找到的字加框。收藏现在的网址，下次打开也是这套配色',
    targets: {
      label: '按对象筛选',
      any: '全部对象',
      text: '文字',
      table: '表格',
      stroke: '线条和符号',
      page: '整页新增、删除',
    },
    statuses: {
      label: '按状态筛选',
      any: '全部状态',
      unreviewed: '未确认',
      approved: '没问题',
      rejected: '需处理',
      dismissed: '误报',
      noted: '有备注',
    },
    needsAction: (count) => `需处理 ${count} 项`,
    needsActionHint: '只显示需处理的项',
    reviewed: (status, note) =>
      [status, note === null ? null : `备注“${note}”`].filter((part) => part !== null).join('，'),
    withCount: (name, count) => `${name}（${count}）`,
    shown: (count, open) => (open > 0 ? `显示 ${count} 项（未确认 ${open}）` : `显示 ${count} 项（全部已确认）`),
    noMatch: '没有符合的项',
    findOnPages: '在页面上找',
    noTextMatch: (query) => `改动的文字和备注里都没有“${query}”（没有改动的文字不在搜索范围内）`,
    clearFilter: '取消筛选',
    hiddenByFilters: (query, count) => `「${query}」找到 ${count} 项，被其他筛选条件挡住了`,
    clearOthers: '取消其他筛选',
    running: (done, total) => `正在比较（${done} / ${total} 页）。比较完后才编号`,
    remaining: (left, total) => `还有 ${left} / ${total} 项未确认`,
    withUnexplained: (count) => `（含未解释 ${count} 项）`,
    allReviewed: (total) => `${total} 项全部已确认`,
    reviewedBut: (total, moved) => `${total} 项全部已确认（另有 ${moved} 项仅移动的未确认）`,
    movedRemaining: (left, total) => `仅移动：还有 ${left} / ${total} 项未确认`,
    movedAllReviewed: (total) => `仅移动：${total} 项全部已确认`,
    next: '下一个未确认',
    nextHint: '跳到清单里下一个还没确认的项',
    undo: '撤销',
    undoHint: (status, item, keys) => `撤销对“${item}”的“${status}”（${keys}）`,
    groupOpen: (left) => `还有 ${left}`,
    groupDone: '已确认',
    suggest: {
      reflow: '换行或分页的位置变了，同样的文字被列成了变更。按「文档」比，只列出文字本身的改动（不比图形和线条）',
      drawing: '这些页面像是线条很多的图纸。按「图纸」比，线条的改动也会列出来',
      textless: '很多页读不出文字。按「图纸」比，会比较页面的样子',
    },
    recognizedThen: '。',
    recognized: {
      flow: {
        found: '判断为文档，只比较了文字，没有比较图形、图像和格式',
        switch: '改按图纸、幻灯片、表单比',
      },
      fixed: {
        found: '已按图纸、幻灯片、表单比较',
        switch: '改按文档比',
      },
    },
    suggestAction: {
      flow: '改按「文档」比',
      fixed: '改按「图纸」比',
    },
    swapped: (old, now) => `按 PDF 里记录的日期，旧的这份反而更新（旧 ${day(old)}，新 ${day(now)}）。旧和新可能放反了`,
    swapAction: '交换后重新比较',
    ordered: (by) => `按${by === 'names' ? '文件名' : ' PDF 里记录的日期'}判断了新旧。反了的话，可以用上面的 ⇄ 交换`,
    none: '没有变更',
    noneCompared: '能比较的文字里没有变更',
    allPages: '显示全部页码',
    identical: '两个文件的内容完全相同',
    identicalHint: '可能把同一个文件选了两次。',
    chooseAgain: '重新选择文件',
    imageOnly: (files) =>
      files.old && files.new
        ? '两个 PDF 都只有图像，读不出文字和线条。只比较页面的样子'
        : files.old
          ? '旧版 PDF 只有图像，读不出文字和线条。新版的文字和线条都会列成新增'
          : '新版 PDF 只有图像，读不出文字和线条。旧版的文字和线条都会列成删除',
    page: (old, now) =>
      old !== null && now !== null
        ? old === now
          ? `第 ${now} 页`
          : `旧 ${old} → 新 ${now} 页`
        : old !== null
          ? `旧版第 ${old} 页`
          : `新版第 ${now} 页`,
    failed: '比较失败',
    otherKept: (way, count, unsaved) =>
      `按「${way}」比较时的确认状态和备注（${count} 项）都还在，点上面的「${way}」就能回去` +
      (unsaved ? '。还没有存进确认记录（JSON）' : ''),
    textOnly: '只比较了文字，不比较图形、图像，也不比较格式（删除线、下划线、颜色等）',
    noText: '没有文字的 PDF 无法按「文档」比较，所以改按「图纸」比较了',
    textless: (pages, all = false) =>
      `读不出文字的页没有比较（${sides(pages, all)}）：这些页上的文字是图像或画出来的图形，或者整页只有图`,
    outlined: (pages, all = false) => `${sides(pages, all)}的文字是画出来的图形，读不出文字。这些文字的差别会列成线段的新增、删除`,
    pictured: (pages, all = false) =>
      [
        pages.old.length > 0 && `${sides({ old: pages.old, new: [] }, all)}是图像，读不出文字。新版对应页上的文字会列成新增`,
        pages.new.length > 0 && `${sides({ old: [], new: pages.new }, all)}是图像，读不出文字。旧版对应页上的文字会列成删除`,
      ]
        .filter(Boolean)
        .join('。'),
    repenned: (pages, widths, dashes, all = false) =>
      `${sides(pages, all)}的线，整体换了${[widths && '粗细', dashes && '虚线的画法'].filter(Boolean).join('和')}，` +
      '多半是出图（打印）时的设置不同。只有这种差别的线没有列出来',
    throughText: (pages, places, all = false) =>
      `${sides(pages, all)}有 ${places} 处的线，在一个版本里到文字旁断开，在另一个版本里从文字上穿过去。线还是同一条，没有列出来`,
    throughTextToo: (places) => `。另有 ${places} 处，只差线到文字旁断不断开，也没有列出来`,
    timedOut: '两份文字差得太多，没能在限定时间内比完',
    wholeFile: '页眉页脚',
    repeated: '多页上相同的变更',
    repeatedPages: (count) => `${count} 页`,
  },
  item: {
    changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
    // What was done comes first, as Chinese says it (新增线段 4 条); a change of its look is said of the text.
    restyled: (value, how) => `“${value}” ${how}`,
    restyledWay: (change) =>
      change === null
        ? '改了格式'
        : // With 的: “环” 字号变小 was read as a size of the name 环.
          `的${[change.size && (change.size[1] < change.size[0] ? '字号变小' : '字号变大'), change.turn !== null && '方向变了']
            .filter(Boolean)
            .join('、')}`,
    restyledTo,
    added: (value) => `新增“${value}”`,
    removed: (value) => `删除“${value}”`,
    moved: (value) => `移动“${value}”`,
    relaid: (value) => `“${value}”排版变动`,
    sameWords: '（文字未变）',
    strokesAdded: (count) => `新增${strokes(count)}`,
    strokesRemoved: (count) => `删除${strokes(count)}`,
    strokesChanged: (count) => `变更${strokes(count)}`,
    strokesReplaced: (was, now) => `变更线段 ${was} → ${now} 条`,
    strokesMoved: (count) => `移动${strokes(count)}`,
    markAdded: (name) => `新增符号“${name}”`,
    markRemoved: (name) => `删除符号“${name}”`,
    markMoved: (name) => `移动符号“${name}”`,
    markChanged: (was, now) => `符号 ${was} → ${now}`,
    markRedrawn: (name) => `符号“${name}”换了画法`,
    markTurned: (name, how) => `符号“${name}”${how}`,
    turnedWay: ({ turn, flipped }) => [flipped && '左右镜像', turn && '旋转'].filter(Boolean).join('并'),
    turnedTo,
    markBy: (mark, text) => `${mark}（${text}）`,
    figureMoved: (percent) => (percent === null ? '整张图移动' : `整张图移动并${percent > 100 ? '放大' : '缩小'}到 ${percent}%`),
    pageAdded: '新增页',
    pageRemoved: '删除页',
    unexplained: '未解释的差异',
    separator: ' ／ ',
    header: (text) => `页眉：${text}`,
    footer: (text) => `页脚：${text}`,
    renumbered: (oldValue, newValue) => `编号 ${oldValue} → ${newValue}`,
    places: (count) => `（${count} 处）`,
    sentence: (value, count) => `“${value}” 改了 ${count} 处`,
    movedChanged: (value, changes) => `移动“${value}”（${changes}）`,
    changedPlaces: (count) => `改了 ${count} 处`,
    inTable: (where, text) => `${where}：${text}`,
    cellAt: (row, column) => `${row}·${column}`,
    cellPart: (column, text) => `${column} ${text}`,
    tableHead: '表头',
    rowAdded: (values) => `新增行：${values}`,
    rowRemoved: (values) => `删除行：${values}`,
    columnAdded: (name) => `新增列：${name}`,
    columnRemoved: (name) => `删除列：${name}`,
    tableAdded: (name) => `新增表格“${name}”`,
    tableRemoved: (name) => `删除表格“${name}”`,
    tableMoved: (name) => `移动表格“${name}”`,
    tableRelaid: (name) => `表格“${name}”排版变动`,
    tableRestyled: (name, how) => `表格“${name}” ${how}`,
    sameContents: '（内容未变）',
    contentsApart: '（内容的改动另行列出）',
  },
  sheet: {
    called: (page, sheet) => `${sheet}（${page}）`,
    printed: (page) => `纸面页码 ${page}`,
    side: (side, sheet) => `${side}　${sheet}`,
    several: (names, total) => `图纸：${names.join('、')}${total === null ? '' : ` 等 ${total} 张`}`,
    printedOn: (names, total) => `纸面页码 ${names.join('、')}${total === null ? '' : ` 等 ${total} 页`}`,
  },
  where: {
    block: (head) => (head === null ? '图签' : `图签“${head}”`),
    outside: (part) => `图框外${partOf(part, PARTS) && `（${partOf(part, PARTS)}）`}`,
    pageNumber: '页码',
    inFigure: (figure, spot) => `${figure} ${spot}`,
    title: (figure) => `${figure}（图名）`,
    axes: (within, outside, { near, part }) =>
      [...within.map((name) => `${name}轴`), ...outside.map((name) => `${name}轴外侧`)].join('/') + near + (part && ` ${part}`),
    field: (name, near) => `${name}区${near}`,
    near: (label) => `“${label}”附近`,
    clause: (section, number) => `${section} ${number}`,
    old: (clause) => `${clause}（旧版）`,
    part: (part) => partOf(part, PARTS),
    partOfPage: (part) => (partOf(part, PARTS) ? `页面${partOf(part, PARTS)}` : ''),
  },
  review: {
    unreviewed: '未确认',
    approved: '没问题',
    rejected: '需处理',
    dismissed: '误报',
  },
  detail: {
    lookCloser: '滚轮缩放，拖动平移，双击复原',
    lookReset: '复原',
    empty: '点清单里的一项或页面上的标记，就能在这里确认',
    note: '备注',
    noteRejected: '备注（要做什么）',
    askTitle: (number) => `${number === undefined ? '' : `#${number} `}已标为需处理。可以写下要做什么（也可以不写）`,
    askNext: '下一项',
    askSkip: '不写备注，下一项',
    askKeep: '备注不变，下一项',
    verdictHint: {
      approved: '这处改动没问题',
      rejected: '这处改动需要处理：修改、核实、通知别人等。要做什么，可以写在备注里',
      dismissed: '其实没有改动（工具误报）',
    },
    verdictPressed: '。再点一次，回到未确认（按键是 U）',
    fold: '收起局部图和备注',
    unfold: '显示局部图和备注',
    foldHint: '把局部图和备注框收成一行，页面和清单更宽。写好的备注不会丢',
    unfoldHint: '显示选中那一项的局部图和备注框',
    whole: '全文',
    wholeTitle: (number) => (number === undefined ? '全文' : `#${number} 的全文`),
    wholeSame: '旧、新（文字相同）',
    wholePlaces: (count) => `改动之处（${count}）`,
    wholeCells: (count) => `该行各格（${count}）`,
    wholeColumnCells: (count) => `该列各格（${count}）`,
    cell: (name, value) => `${name}：${value}`,
    wholeContext: '所在的句子',
    wholeTable: '在表中的位置',
    tableTitle: '表格标题',
    tableName: (caption) => `表：${caption}`,
    tableRow: (row) => `行：${row}`,
    tableColumn: (column) => `列：${column}`,
    close: '关闭',
    repeated: (count, pages) => `${count} 页上有相同的变更：${sides(pages)}`,
  },
  several: {
    open: (count, kinds, shown, apart) =>
      `${shown ? '清单里' : ''}未确认的 ${count} 项` +
      (kinds > 1 ? `里有 ${kinds} 种改动` : apart ? '是同一类，但每一项改的都不一样' : '都是同一种改动'),
    openHint: '点一种，可以把同样的改动一起确认',
    picked: (count, kinds, apart) =>
      kinds > 1 ? `选中的 ${count} 项里有 ${kinds} 种改动` : apart ? `选中的 ${count} 项是同一类，但每一项改的都不一样` : `选中的 ${count} 项都是同一种改动`,
    apart: '（每一项改的都不一样）',
    count: (count) => `${count} 项`,
    more: (kinds) => `显示另外 ${kinds} 种`,
    pickHint: (count) => `一起选中这 ${count} 项`,
    showHint: '显示这一项',
    stepHint: '每点一下，在页面上显示其中的下一项',
    drop: '去掉',
    dropHint: '把这种改动从选中的里面去掉',
    selected: (count) => `已选中 ${count} 项`,
    clear: '取消选择',
    left: (count) => `已确认的 ${count} 项没有选`,
    same: (count) => `同样的改动 ${count} 项，一起选中`,
    others: (count) => `另外选中了 ${count} 项`,
    back: '回到选中的项',
    summary: '回到汇总',
    summaryHint: '回到未确认各项的汇总（同样的改动各有几项）',
    tick: '选中，一起确认',
    pick: (count, some) => `选中${some ? '未确认的' : '这'} ${count} 项`,
    pickThese: (group) => `把${group === null ? '显示中' : `“${group}”`}的项一起选中，一次确认`,
    letGo: '取消选中',
    verdictHint: (count, status) => `把 ${count} 项都标为“${status}”`,
    note: (count, after) => (after ? '备注（接在原有备注后面）' : `备注（写到全部 ${count} 项）`),
    askTitle: (count, after) =>
      `${count} 项已标为需处理。可以写下要做什么（写到全部 ${count} 项${after ? '，接在原有备注后面' : ''}，也可以不写）`,
    said: (count, status) => `已把 ${count} 项标为“${status}”`,
    undoHint: (status, count, keys) => `撤销对 ${count} 项的“${status}”（${keys}）`,
    fold: '收起汇总',
    unfold: '显示汇总',
    selection: { fold: '收起选中的改动和备注', unfold: '显示选中的改动和备注' },
  },
  export: {
    button: '导出',
    json: '确认记录（JSON，用于以后接着确认）',
    csv: '清单（CSV，可用 Excel 打开）',
    csvShown: (count) => `显示中的 ${count} 项的清单（CSV，可用 Excel 打开）`,
    csvAll: (count, moved) =>
      moved > 0
        ? `全部 ${count} 项的清单（CSV，可用 Excel 打开，含仅移动 ${moved} 项）`
        : `全部 ${count} 项的清单（CSV，可用 Excel 打开）`,
    fileName: (oldName, newName, way) => `差异_${way}_${stems(oldName, newName)}`,
    shownSuffix: (narrowed) => (narrowed ? '_筛选' : '_不含仅移动'),
  },
  draft: {
    none: '无',
    there: '有',
    valueChanged: '修改数值',
    textChanged: '修改文字',
    noteChanged: '修改注释',
    cellChanged: (row, column) => (row === '' && column === '' ? '修改表格内容' : `修改表格中的“${[row, column].filter(Boolean).join('·')}”`),
    headChanged: '修改表头',
    renumbered: '修改编号',
    added: (text) => (text === null ? '新增注释' : `新增“${text}”`),
    removed: (text) => (text === null ? '删除注释' : `删除“${text}”`),
    moved: (text) => (text === null ? '注释移位' : `“${text}”移位`),
    movedChanged: '注释移位并修改文字',
    relaid: (text) => `${text === null ? '注释' : `“${text}”`}的换行或间距调整`,
    sameWords: '（文字相同）',
    resized: (text) => `${text === null ? '注释' : `“${text}”`}的字号调整`,
    turned: (text) => `${text === null ? '注释' : `“${text}”`}的方向调整`,
    points: (size) => `${size} pt`,
    degrees: (turn) => `${turn > 0 ? '顺' : '逆'}时针旋转 ${Math.abs(turn)}°`,
    asBefore: '原方向',
    table: {
      added: (name) => `新增表格${name && `“${name}”`}`,
      removed: (name) => `删除表格${name && `“${name}”`}`,
      moved: (name) => `表格${name && `“${name}”`}移位`,
      relaid: (name) => `表格${name && `“${name}”`}的版式调整`,
      changed: (name) => `表格${name && `“${name}”`}的字号或方向调整`,
    },
    row: { added: (name) => `表格新增行${name && `“${name}”`}`, removed: (name) => `表格删除行${name && `“${name}”`}`, moved: (name) => `表格的行${name && `“${name}”`}移位` },
    column: { added: (name) => `表格新增列${name && `“${name}”`}`, removed: (name) => `表格删除列${name && `“${name}”`}`, moved: (name) => `表格的列${name && `“${name}”`}移位` },
    sheetAdded: (name) => `新增图纸${name && `“${name}”`}`,
    sheetRemoved: (name) => `删除图纸${name && `“${name}”`}`,
    figureMoved: '调整图在图纸上的位置',
    figureResized: '调整图的大小',
    percent: (scale) => `${Math.round(scale * 100)}%`,
    oldPlace: '原位置',
    away: (way) => `由原位置${wayText(way, ['右移', '左移', '下移', '上移'], '，')}（图纸上的距离）`,
    markChanged: '更换符号',
    markAdded: '新增符号',
    markRemoved: '删除符号',
    markMoved: (mark) => `“${mark}”的符号移位`,
    markTurned: (mark) => `“${mark}”的符号改变方向`,
    flipped: '左右镜像',
    andInside: (text) => `${text}（符号内的线条也有改动）`,
    shapeMoved: '图形移位',
    leaderMoved: (note) => `修改注释“${note}”的引线`,
    leaderAdded: (note) => `新增注释“${note}”的引线`,
    leaderRemoved: (note) => `删除注释“${note}”的引线`,
    toOldNote: '从注释原位置引出',
    toNewNote: '从注释新位置引出',
    dashed: '虚线',
    solid: '实线',
    dashesChanged: '修改线型',
    widthChanged: '修改线宽',
    width: (mm) => `${mm.toFixed(2)} mm`,
    cells: '／',
    separator: ' ／ ',
    cell: (column, value) => `${column}：${value}`,
  },
  ai: {
    button: '起草说明',
    working: (done, total) => `AI ${done}/${total}`,
    hint: '为每处改动起草“变更事项”“变更前”“变更后”（可选）',
    title: '起草变更说明',
    lead: '为每处改动写出“变更事项”“变更前”“变更后”，写好后可以修改。不使用这个功能，比较和导出也都能正常使用。',
    own: {
      title: '由工具起草',
      what: '文字和数值的修改、位置的移动、图纸图例里有说明的符号，工具自己就能写。不发送任何内容，也不收费。',
      write: (count, shown) => `写${shown ? '列表中显示的' : ''} ${count} 项`,
      wrote: (count) => `已写好 ${count} 项`,
      nothing: '没有工具自己能写的改动',
      done: '工具自己能写的都已经写好了',
    },
    rest: {
      title: '其余的用 AI 起草（可选）',
      nothing: '没有需要交给 AI 的改动了。',
      all: '工具能写的也让 AI 写',
    },
    url: 'AI 服务的网址',
    urlHint: '从列表中选择，或粘贴服务文档里的 API 网址',
    key: 'API 密钥',
    keyHint: '不会保存。关闭或重新载入页面后就会清除',
    model: '模型',
    modelHint: '请选择能识别图像的模型',
    load: '读取列表',
    loading: '读取中…',
    loaded: (count, pictures) => `有 ${count} 个模型可选${pictures ? '。请选择能识别图像的模型' : ''}`,
    sends: (host, pictures) =>
      `点“开始”后，会把${pictures ? '改动处的图像（旧版和新版）、文字、位置、图号和图名' : '改动处的文字、所在的句子和位置'}发送到${host === null ? '上面网址的服务' : ` ${host}`}。不会发送 PDF 文件本身。费用由该服务按你与它的约定收取。`,
    scope: (count, which) =>
      count === 0 ? '没有需要填写的改动' : `将填写${{ all: '', shown: '列表中显示的', rest: '还没有说明的', left: '工具写不了的' }[which]} ${count} 项改动（误报除外）`,
    once: (count) => `。相同的改动只问一次，实际向 AI 询问 ${count} 项`,
    again: (count) => `已有说明的 ${count} 项也重新写（手动修改过的也会被覆盖）`,
    left: (most, left) => `每次最多 ${most} 项。其余 ${left} 项，完成后再点一次“开始”即可继续`,
    start: '开始',
    stop: '停止',
    close: '关闭',
    progress: (done, total) => `共 ${total} 项，已完成 ${done} 项。关闭这个窗口也会继续`,
    ended: (written, unsure, failed) =>
      written === 0
        ? '没有写成'
        : `已起草 ${written} 项` +
          (unsure > 0 ? `，其中 ${unsure} 项需要核对（列表中标有“?”）` : '') +
          (failed > 0 ? `。其余 ${failed} 项没有写成` : ''),
    aborted: (written) => (written === 0 ? '已停止' : `已停止。写好的 ${written} 项已保留`),
    details: '详情',
    faults: {
      empty: '请填写网址',
      invalid: '网址格式不正确',
      insecure: '用 http:// 时密钥会不加密地发送，因此不能使用（本机的 localhost 除外）',
    },
    needsKey: '请填写 API 密钥',
    needsModel: '请填写模型',
    failures: {
      key: 'API 密钥没有通过。请检查密钥及其权限',
      credit: '余额或额度不足。请检查该服务的账户',
      missing: '找不到这个网址或模型。请检查两者',
      network: '无法连接。请检查网址和网络。不允许从浏览器直接调用的服务无法使用',
      busy: '服务繁忙，或已达到调用次数限制。请稍后再试',
      timeout: '服务没有在规定时间内回答',
      refused: '服务拒绝回答',
      cut: '回答中途被截断。请换一个模型',
      other: '服务返回了错误。也请确认所选模型能识别图像',
    },
    says: (detail) => `服务的说明：${detail}`,
    noModels: '无法读取模型列表。请直接填写模型名称',
    fields: { what: '变更事项', before: '变更前', after: '变更后' },
    by: { tool: '工具起草', ai: 'AI 起草', unsure: 'AI 起草，待核对', person: '手动填写' },
    byHint: '导出的 CSV 中“填写”一栏也会注明',
  },
  resume: {
    waiting: (name, old, now) =>
      `已读入 ${name}。放入同样的两个 PDF（旧版 ${old}，新版 ${now}），比较完后确认状态和备注会恢复`,
    applied: (name, applied, written, missing) =>
      (applied === 0 && written === 0 && missing === 0
        ? `${name} 里没有确认状态和备注`
        : applied === 0 && written > 0
          ? `已从 ${name} 恢复 ${written} 项的变更说明`
          : `已从 ${name} 恢复 ${applied} 项的确认状态和备注${written > 0 ? `，以及 ${written} 项的变更说明` : ''}`) +
      (missing > 0 ? `。另有 ${missing} 项找不到同样的改动，没有恢复` : ''),
    switched: (way) => `按记录用「${way}」比较`,
    switchedTo: (way) => `将按记录用「${way}」比较`,
    otherFiles: (name) => `${name} 是其他文件的比较记录，没有恢复确认状态和备注`,
    reversed: (name) => `${name} 是把旧版和新版交换后比较的记录。交换后，确认状态和备注会恢复`,
    otherMode: (name, way) => `${name} 是按「${way}」比较的记录。改按「${way}」比较后，确认状态和备注会恢复`,
    notRecord: (name) => `${name} 不是本工具导出的确认记录（JSON）`,
    several: '请只选一个确认记录（JSON）',
  },
  find: {
    placeholder: '查找页面上的文字',
    sides: '在哪个文件里',
    previous: '上一处',
    next: '下一处',
    close: '关闭',
    none: '新旧两版里都没有',
    textless: (old, now) =>
      `扫描图等没有文字数据的页找不了（${[old > 0 && `旧版有 ${old} 页`, now > 0 && `新版有 ${now} 页`].filter(Boolean).join('，')}）`,
  },
  newComparison: {
    button: '比较其他文件',
    discards: '没有存进确认记录（JSON）的确认状态、备注等会丢失。要比较其他文件吗？',
    withDropped: (count) => (count === 1 ? '用这个 PDF 开始新的比较吗？当前结果会关闭，另一个 PDF 在下一页选' : '用这两个 PDF 开始新的比较吗？当前结果会关闭'),
    lost: '没有存进确认记录（JSON）的确认状态、备注等会丢失。',
    start: '开始比较',
    stay: '留在当前结果',
  },
  csv: {
    header: ['编号', '旧版页码', '新版页码', '类型', '旧版内容', '新版内容', '状态', '备注'],
    kind: {
      added: '新增',
      removed: '删除',
      changed: '变更',
      moved: '仅移动',
      unexplained: '未解释',
    },
    sheet: ['图号', '图名'],
    printed: ['旧版纸面页码', '新版纸面页码'],
    place: '位置',
    strokes,
    mark: (name) => `符号“${name}”`,
    markTurned: turnedTo,
    figure: (lines, texts) => `图（线段 ${lines} 条${texts > 0 ? `、文字 ${texts} 处` : ''}）`,
    figureScaled: (percent) => `图的大小 ${percent}%`,
    page: '整页',
    movedText: '移动',
    apart: (kind) => `${kind}（内容的改动另行列出）`,
    restyled: '格式变更',
    restyledTo,
    movedChanged: '移动并改动',
    renumbered: '重新编号',
    inHeader: (kind) => `页眉 ${kind}`,
    inFooter: (kind) => `页脚 ${kind}`,
    inTable: (kind) => `表格 ${kind}`,
    tableRow: (kind) => `表格行 ${kind}`,
    tableColumn: (kind) => `表格列 ${kind}`,
    wholeTable: (kind) => `整个表格 ${kind}`,
    relaid: '排版变动',
    tableNames: ['表格', '行', '列'],
    tableHead: '表头',
    history: ['变更事项', '变更前', '变更后', '填写'],
    writtenBy: { tool: '工具', ai: 'AI', unsure: 'AI（待核对）', person: '手动填写' },
    several: (kind, count) => `${kind}（${count} 处）`,
    changes: '改动内容',
    context: '所在的句子',
    pageRuns: (runs) => runs.join('、'),
    part: {
      changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
      added: (value) => `新增“${value}”`,
      removed: (value) => `删除“${value}”`,
    },
  },
};
