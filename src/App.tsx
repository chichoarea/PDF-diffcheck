import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { PdfOpenError, type PdfEngine } from './core/engine';
import type { Palette } from './core/overlay';
import { DEFAULT_PARAMS } from './core/params';
import { swappedDates, type CompareMode } from './core/report';
import { readRecord } from './core/resume';
import { pdfjsEngine } from './engine/pdfjsEngine';
import { LANGUAGE_TAGS, chooseLanguage, messages, withLanguage, type Language } from './i18n';
import { keep, keptOf, type Kept } from './state/kept';
import { inRecordOrder, isRecordFile, type Resume } from './state/resume';
import { bothReady, initialSlots, orderingSlotsReducer, planDrop, type Slot, type SlotIndex } from './state/slots';
import { newerByName } from './core/fileOrder';
import { DropPage, type Refusal } from './ui/DropPage';
import { ResultView, type LeftView, type LoadedPdf } from './ui/ResultView';
import { NO_SETTINGS, type AiSettings } from './ui/useAi';
import { PagingContext, choosePaging, withPaging, type Paging } from './ui/paging';
import { PaletteContext, choosePalette, withPalette } from './ui/palette';
import { MessagesContext } from './ui/useMessages';

type Doc = LoadedPdf;

const engine: PdfEngine<HTMLCanvasElement> = pdfjsEngine;

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
/** The same file as one that is being compared, put in once more. */
const isCompared = (file: File, slots: readonly Slot<LoadedPdf>[]) =>
  slots.some(({ status, ...slot }) => {
    const other = status === 'ready' && 'doc' in slot ? slot.doc.file : null;
    return other !== null && other.name === file.name && other.size === file.size && other.lastModified === file.lastModified;
  });

/**
 * Two files dropped or chosen together come in the system's order, which says
 * nothing about which is the old one. Where the dates the files give say the
 * first is the newer (by the same rule as the note that they may be the wrong
 * way round), it goes to 新; where the dates say nothing, by the names
 * (改訂前 and 改訂後, v9 and v10). The page says so (see ResultView).
 */
const slotsReducer = orderingSlotsReducer<Doc>((first, second) => {
  const after = DEFAULT_PARAMS.suggest.swappedAfter;
  const [a, b] = [first.doc.display.dates, second.doc.display.dates];
  if (swappedDates({ old: a, new: b }, after) !== null) return 'dates';
  // The dates say they are in order: the names are not asked.
  if (swappedDates({ old: b, new: a }, after) !== null) return null;
  return newerByName(first.name, second.name) === true ? 'names' : null;
});

export function App() {
  const [state, dispatch] = useReducer(slotsReducer, undefined, initialSlots<Doc>);
  const [dragging, setDragging] = useState(false);
  /**
   * The last files dropped that were not taken: more of them than there are
   * free slots. The page says so, each time anew (`times`).
   */
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const refuse = useCallback(() => setRefusal((last) => ({ times: (last?.times ?? 0) + 1 })), []);
  // How to compare: as the files look ('auto', see core/kind.ts) until the
  // user says otherwise on the result page, or a record of an earlier review
  // does. Never remembered: the next two files are looked at afresh.
  const [mode, setMode] = useState<CompareMode | 'auto'>('auto');
  /**
   * A record of an earlier review, put in to go on with it: kept until the
   * comparison of the same two files is done (see ResultView). Or why a file
   * put in as one was not taken.
   */
  const [resume, setResume] = useState<Resume | null>(null);
  /** A way picked by hand is not the record's any more. */
  const pickMode = useCallback((next: CompareMode) => {
    setMode(next);
    setResume((last) => (last?.kind === 'record' && last.switched ? { ...last, switched: false } : last));
  }, []);
  const resumed = useCallback((used: Resume) => setResume((last) => (last === used ? null : last)), []);
  /**
   * What was left of each way of comparing the two files on the result page
   * on going to the other way: the marks, and where the review was, to come
   * back to (see ResultView). Of those two files only, in that order.
   */
  const [kept, setKept] = useState<Kept<LeftView> | null>(null);
  /** The AI service its user filled in: kept for the next two files, and gone with the page. */
  const [aiSettings, setAiSettings] = useState<AiSettings>(NO_SETTINGS);
  /** Files dropped while two others are compared: what to do with them is asked first (see DropAsk). */
  const [offered, setOffered] = useState<File[] | null>(null);
  const resumeRef = useRef(resume);
  resumeRef.current = resume;
  const [language, setLanguage] = useState<Language>(() =>
    chooseLanguage(window.location.search, navigator.languages),
  );
  const t = messages[language];
  useEffect(() => {
    document.title = t.appTitle;
    document.documentElement.lang = LANGUAGE_TAGS[language];
  }, [language, t]);
  /** A language picked by hand goes into the address, so that a bookmark keeps it. */
  const pickLanguage = useCallback((next: Language) => {
    setLanguage(next);
    window.history.replaceState(null, '', withLanguage(window.location.href, next));
  }, []);
  /** The colours of the marks: kept in the address too. The style sheet has both sets (see palette.ts). */
  const [palette, setPalette] = useState(() => choosePalette(window.location.search));
  useLayoutEffect(() => {
    document.documentElement.dataset.palette = palette;
  }, [palette]);
  const colours = useMemo(
    () => ({
      palette,
      onPalette: (next: Palette) => {
        setPalette(next);
        window.history.replaceState(null, '', withPalette(window.location.href, next));
      },
    }),
    [palette],
  );
  /** How a document is gone through: kept in the address in the same way (see paging.ts). */
  const [paging, setPaging] = useState(() => choosePaging(window.location.search));
  const goingThrough = useMemo(
    () => ({
      paging,
      onPaging: (next: Paging) => {
        setPaging(next);
        window.history.replaceState(null, '', withPaging(window.location.href, next));
      },
    }),
    [paging],
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const nextLoadId = useRef(1);
  /** Loads of files taken out before they were open: each is closed as it opens. */
  const dropped = useRef(new Set<number>());

  const ready = bothReady(state);
  const comparing = ready !== null;
  const comparingRef = useRef(comparing);
  comparingRef.current = comparing;

  /** `ordered`: the files are in their order already, old first (see inRecordOrder). */
  const addFiles = useCallback((files: File[], ordered = false) => {
    const targets = planDrop(stateRef.current, files.length);
    if (targets === null) {
      refuse();
      return;
    }
    setRefusal(null);
    // Both files at once: put in order once both are open (see slotsReducer).
    const together = targets.length === 2 && !ordered ? nextLoadId.current : undefined;
    targets.forEach((slot, i) => {
      const file = files[i];
      if (!file) return;
      const loadId = nextLoadId.current++;
      dispatch({ type: 'start', slot, loadId, name: file.name, together });
      file
        .arrayBuffer()
        .then((buffer) => engine.open(new Uint8Array(buffer)))
        .then(
          (display) => {
            if (dropped.current.delete(loadId)) void display.close();
            else dispatch({ type: 'loaded', loadId, doc: { file, display, pages: display.pages } });
          },
          (error: unknown) => {
            if (dropped.current.delete(loadId)) return;
            dispatch({
              type: 'failed',
              loadId,
              reason: error instanceof PdfOpenError ? error.reason : 'unknown',
            });
          },
        );
    });
  }, [refuse]);

  /**
   * Files dropped or chosen. PDFs go into the slots. A record of an earlier
   * review is kept, and says how to compare (as then); by the names of the files, it
   * also says which one is the old one, for two PDFs put in with it or after
   * it. Once the files are compared, only a record is taken as it comes; with
   * other PDFs it is asked whether to compare those instead.
   */
  const takeFiles = useCallback(
    async (files: File[]) => {
      const records = files.filter(isRecordFile);
      const pdfs = files.filter((file) => !isRecordFile(file));
      const onResult = comparingRef.current;
      if (onResult && pdfs.some((file) => !isCompared(file, stateRef.current.slots))) {
        setOffered(files);
        return;
      }
      if (records.length > 1) {
        setResume({ kind: 'several' });
        return;
      }
      const earlier = resumeRef.current;
      let record = earlier?.kind === 'record' ? earlier.record : null;
      const [file] = records;
      if (file) {
        record = readRecord(await file.text().catch(() => ''));
        if (record === null) {
          setResume({ kind: 'notRecord', name: file.name });
        } else {
          // The files are compared as they were then, so that its marks find their changes.
          setResume({ kind: 'record', name: file.name, record, switched: !onResult });
          if (!onResult) setMode(record.mode);
        }
      } else if (!onResult) {
        // What was said of a file put in before is about that file.
        setResume((last) => (last?.kind === 'record' ? last : null));
      }
      if (onResult || pdfs.length === 0) return;
      const ordered = record && inRecordOrder(pdfs, record);
      addFiles(ordered ?? pdfs, ordered !== null);
    },
    [addFiles],
  );

  // The whole window is the drop target. Always cancel the default, or the
  // browser would navigate away to the dropped file.
  useEffect(() => {
    let depth = 0;
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth++;
      setDragging(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      void takeFiles([...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [takeFiles]);

  const swap = useCallback(() => {
    dispatch({ type: 'swap' });
    setKept(null);
  }, []);
  /** The wrong file was put in: out with it, and its document closed. */
  const remove = useCallback((slot: SlotIndex) => {
    const current = stateRef.current.slots[slot];
    if (current.status === 'loading') dropped.current.add(current.loadId);
    if (current.status === 'ready') void current.doc.display.close();
    dispatch({ type: 'remove', slot });
    setRefusal(null);
    setKept(null);
  }, []);

  // 新しい比較: back to the empty page. The two documents are closed once
  // the result page that was drawing them is gone.
  const leaving = useRef<Doc[]>([]);
  const startOver = useCallback(() => {
    leaving.current = bothReady(stateRef.current)?.map((slot) => slot.doc) ?? [];
    dispatch({ type: 'clear' });
    setMode('auto');
    setRefusal(null);
    setResume(null);
    setKept(null);
    setOffered(null);
  }, []);
  /** The files to compare instead, once the page of the last two is gone. */
  const following = useRef<File[]>([]);
  useEffect(() => {
    if (comparing) return;
    for (const doc of leaving.current.splice(0)) void doc.display.close();
    const files = following.current.splice(0);
    if (files.length > 0) void takeFiles(files);
  }, [comparing]);

  // A new pair, or the same pair swapped, is a new comparison from scratch.
  // Compared the other way, it is another comparison; what was left of each
  // way is kept, to come back to.
  const pair = ready && `${ready[0].loadId}:${ready[1].loadId}`;
  return (
    <MessagesContext.Provider value={t}>
      <PaletteContext.Provider value={colours}>
        <PagingContext.Provider value={goingThrough}>
          {ready && pair ? (
            <ResultView
              key={`${pair}:${mode}`}
              older={ready[0]}
              newer={ready[1]}
              ordered={state.ordered}
              mode={mode}
              onMode={(next, left, from) => {
                if (from) setKept((last) => keep(last, pair, from, left));
                pickMode(next);
              }}
              // Nothing was left yet of two files the tool is still to look at.
              back={mode === 'auto' ? undefined : keptOf(kept, pair, mode)}
              other={mode === 'auto' ? undefined : keptOf(kept, pair, mode === 'flow' ? 'fixed' : 'flow')}
              onSwap={swap}
              onNew={startOver}
              dropped={offered}
              onTakeDropped={() => {
                following.current = offered ?? [];
                startOver();
              }}
              onLeaveDropped={() => setOffered(null)}
              resume={resume}
              onResumed={resumed}
              aiSettings={aiSettings}
              onAiSettings={setAiSettings}
            />
          ) : (
            <DropPage
              slots={state.slots}
              dragging={dragging}
              refusal={refusal}
              resume={resume}
              onFiles={takeFiles}
              onSwap={swap}
              onRemove={remove}
              language={language}
              onLanguage={pickLanguage}
            />
          )}
        </PagingContext.Provider>
      </PaletteContext.Provider>
    </MessagesContext.Provider>
  );
}
