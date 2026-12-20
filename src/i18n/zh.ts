import { pageRuns, type SidePages } from '../core/report';
import { stems, type Messages } from './ja';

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
    resumeHint: '有上次的确认记录（JSON）的话，和 PDF 一起放进来，就能接着确认',
    privacy: '文件只在这个浏览器里处理，不会上传',
  },
  mode: {
    label: '比较方式',
    choose: '先在上面选择要比较的是哪一类',
    options: {
      fixed: {
        title: '图纸、幻灯片、表单',
        hint: '页面的版面不变',
        compares: '逐页比较文字、线条和图像',
        short: '图纸',
      },
      flow: {
        title: '报告、合同、说明书',
        hint: '文字会顺延到下一行、下一页',
        compares: '只比较文字，不比较图形、图像和格式',
        short: '文档',
      },
    },
    described: (title, hint) => `${title}（${hint}）`,
    switchDiscards: '没有存进确认记录（JSON）的确认状态和备注会丢失。要换一种方式重新比较吗？',
  },
  slot: {
    old: '旧',
    new: '新',
    swap: '交换旧版和新版',
    swapDiscards: '没有存进确认记录（JSON）的确认状态和备注会丢失。要交换吗？',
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
    overlayHint: '只在旧版里的是红色，只在新版里的是蓝色，两边都有的是灰色',
    legend: { oldOnly: '仅旧版', newOnly: '仅新版', both: '两版都有' },
    holdSpace: '按住空格看旧版',
    fit: '整页',
    fitHint: '显示整页（双击页面也一样）',
  },
  progress: (done, total) => `${done} / ${total} 页`,
  list: {
    changes: { fixed: '新增、删除、变更', flow: '新增、删除、变更、移动' },
    unexplained: '未解释',
    moved: '仅移动',
    unexplainedHint: '看上去不一样，但没有找到对应的文字或线条改动的地方。点一下，清单里只列这些',
    unexplainedNote: '未解释：看上去不一样，但没有找到对应的文字或线条改动的地方（例如图片或填充变了）',
    movedHint: '内容相同，只是位置变了。点一下，在清单和页面上显示',
    movedAndChanged: (count) => `移动了、字也改了的 ${count} 项，「变更」和「移动」里都算了`,
    search: '搜索清单和备注（#12 按编号）',
    kinds: '按类型筛选',
    /** The button for the items where a number changed, and what it does. */
    numbers: '数字',
    numbersHint: '只显示数字有变化的项（不含编号顺延）',
    targets: {
      label: '按对象筛选',
      any: '全部对象',
      text: '文字',
      table: '表格',
      stroke: '线段',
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
    suggestAction: {
      flow: '改按「文档」比',
      fixed: '改按「图纸」比',
    },
    swapped: (old, now) => `按 PDF 里记录的日期，旧的这份反而更新（旧 ${day(old)}，新 ${day(now)}）。旧和新可能放反了`,
    swapAction: '交换后重新比较',
    ordered: (by, older, newer) =>
      `按${by === 'names' ? '文件名' : ' PDF 里记录的日期'}，把「${older}」作为旧版、「${newer}」作为新版。反了的话，可以用上面的 ⇄ 交换`,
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
    timedOut: '两份文字差得太多，没能在限定时间内比完',
    wholeFile: '页眉页脚',
    repeated: '多页上相同的变更',
    repeatedPages: (count) => `${count} 页`,
  },
  item: {
    changed: (oldValue, newValue) => `${oldValue} → ${newValue}`,
    // What was done comes first, as Chinese says it (新增线段 4 条); a change of format is said of the text.
    restyled: (value) => `“${value}” 改了格式`,
    added: (value) => `新增“${value}”`,
    removed: (value) => `删除“${value}”`,
    moved: (value) => `移动“${value}”`,
    movedSame: (value) => `移动“${value}”（文字未变）`,
    strokesAdded: (count) => `新增线段 ${count} 条`,
    strokesRemoved: (count) => `删除线段 ${count} 条`,
    strokesChanged: (count) => `变更线段 ${count} 条`,
    strokesMoved: (count) => `移动线段 ${count} 条`,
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
  },
  review: {
    unreviewed: '未确认',
    approved: '没问题',
    rejected: '需处理',
    dismissed: '误报',
  },
  detail: {
    note: '备注',
    noteRejected: '备注（要做什么）',
    verdictHint: {
      approved: '这处改动没问题',
      rejected: '这处改动需要处理：修改、核实、通知别人等。要做什么，可以写在备注里',
      dismissed: '其实没有改动（工具误报）',
    },
    verdictPressed: '。再按一次，回到未确认',
    fold: '收起局部图和备注',
    unfold: '显示局部图和备注',
    foldHint: '把局部图和备注框收成一行，页面和清单更宽。写好的备注不会丢',
    unfoldHint: '显示选中那一项的局部图和备注框',
    whole: '全文',
    wholeTitle: (number) => (number === undefined ? '全文' : `#${number} 的全文`),
    wholeSame: '旧、新（文字相同）',
    wholePlaces: (count) => `改动之处（${count}）`,
    wholeCells: (count) => `该行各格（${count}）`,
    cell: (column, value) => `${column}：${value}`,
    wholeContext: '所在的句子',
    wholeTable: '在表中的位置',
    tableName: (caption) => `表：${caption}`,
    tableRow: (row) => `行：${row}`,
    tableColumn: (column) => `列：${column}`,
    close: '关闭',
    repeated: (count, pages) => `${count} 页上有相同的变更：${sides(pages)}`,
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
    shownSuffix: '_筛选',
  },
  resume: {
    waiting: (name, old, now) =>
      `已读入 ${name}。放入同样的两个 PDF（旧版 ${old}，新版 ${now}），比较完后确认状态和备注会恢复`,
    applied: (name, applied, missing) =>
      (applied === 0 && missing === 0
        ? `${name} 里没有确认状态和备注`
        : `已从 ${name} 恢复 ${applied} 项的确认状态和备注`) +
      (missing > 0 ? `。另有 ${missing} 项找不到同样的改动，没有恢复` : ''),
    switched: (picked, way) => `你选的是「${picked}」，按记录改用「${way}」比较`,
    switchedTo: (way) => `已按记录把比较方式改为「${way}」`,
    otherFiles: (name) => `${name} 是其他文件的比较记录，没有恢复确认状态和备注`,
    reversed: (name) => `${name} 是把旧版和新版交换后比较的记录。交换后，确认状态和备注会恢复`,
    otherMode: (name, way) => `${name} 是按「${way}」比较的记录。改按「${way}」比较后，确认状态和备注会恢复`,
    notRecord: (name) => `${name} 不是本工具导出的确认记录（JSON）`,
    several: '请只选一个确认记录（JSON）',
  },
  newComparison: {
    button: '比较其他文件',
    discards: '没有存进确认记录（JSON）的确认状态和备注会丢失。要比较其他文件吗？',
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
    strokes: (count) => `线段 ${count} 条`,
    page: '整页',
    movedText: '移动',
    restyled: '格式变更',
    movedChanged: '移动并改动',
    renumbered: '重新编号',
    inHeader: (kind) => `页眉 ${kind}`,
    inFooter: (kind) => `页脚 ${kind}`,
    inTable: (kind) => `表格 ${kind}`,
    tableRow: (kind) => `表格行 ${kind}`,
    tableColumn: (kind) => `表格列 ${kind}`,
    tableNames: ['表格', '行', '列'],
    tableHead: '表头',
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
