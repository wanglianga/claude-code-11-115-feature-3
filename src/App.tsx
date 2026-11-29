import { useEffect, useState } from 'react';
import { useReader } from './hooks/useReader';
import { store } from './state/readerStore';
import { bilingualStore } from './state/bilingualStore';
import { TopBar } from './components/TopBar';
import { ReaderView } from './components/ReaderView';
import { StatusBar } from './components/StatusBar';
import { NoticeBar } from './components/NoticeBar';
import { TocPanel } from './components/TocPanel';
import { BookmarksPanel } from './components/BookmarksPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { ImportPanel } from './components/ImportPanel';
import { InspectPanel } from './components/InspectPanel';
import { BilingualView } from './components/bilingual/BilingualView';
import { BilingualPanel } from './components/bilingual/BilingualPanel';
import { useBilingual } from './hooks/useBilingual';

export type DrawerTab = 'toc' | 'bookmarks' | 'settings' | 'import' | 'bilingual' | null;
export type AppMode = 'single' | 'bilingual';

export default function App() {
  const s = useReader();
  const b = useBilingual();
  const [drawer, setDrawer] = useState<DrawerTab>(null);
  const [mode, setMode] = useState<AppMode>('single');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      )
        return;
      if (mode === 'single') {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') store.nextPage();
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') store.prevPage();
      } else {
        if (e.key === 'ArrowRight' || e.key === 'PageDown') bilingualStore.nextGroup();
        if (e.key === 'ArrowLeft' || e.key === 'PageUp') bilingualStore.prevGroup();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  if (mode === 'single') {
    if (s.status === 'loading') {
      return <div className="boot">正在打开本地书库…</div>;
    }
    if (s.status === 'error') {
      return <div className="boot error">启动失败：{s.error}</div>;
    }
  } else if (b.status === 'loading') {
    return <div className="boot">正在打开双语书库…</div>;
  } else if (b.status === 'error') {
    return <div className="boot error">双语启动失败：{b.error}</div>;
  }

  const toggle = (tab: Exclude<DrawerTab, null>) =>
    setDrawer((d) => (d === tab ? null : tab));

  return (
    <div className="app">
      <TopBar
        drawer={drawer}
        onToggle={toggle}
        mode={mode}
        onModeChange={(m) => {
          setMode(m);
          setDrawer(null);
        }}
      />
      <div className="main">
        {drawer && mode === 'single' && (
          <aside className="drawer">
            {drawer === 'toc' && <TocPanel />}
            {drawer === 'bookmarks' && <BookmarksPanel />}
            {drawer === 'settings' && <SettingsPanel />}
            {drawer === 'import' && <ImportPanel />}
            {drawer === 'bilingual' && <BilingualPanel />}
          </aside>
        )}
        {drawer && mode === 'bilingual' && (
          <aside className="drawer">
            <BilingualPanel />
          </aside>
        )}
        {mode === 'single' ? (
          <>
            <ReaderView />
            {s.inspectMode && <InspectPanel />}
          </>
        ) : (
          <BilingualView />
        )}
      </div>
      <NoticeBar />
      {mode === 'bilingual' && <BilingualNoticeBar />}
      {mode === 'single' && <StatusBar />}
      {mode === 'bilingual' && <BilingualStatusBar />}
    </div>
  );
}

function BilingualStatusBar() {
  const b = useBilingual();
  if (b.currentGroupIndex < 0) return null;
  return (
    <footer className="statusbar">
      <span>组 {b.currentGroupIndex + 1} / {b.index?.groups.length ?? 0}</span>
      <span>锚：{b.anchorSide === 'src' ? '原文' : '译文'} 段 {b.anchorPara}</span>
      <span className="tag">{b.mode === 'rows' ? '等高行共同滚动' : '两栏联动'}</span>
      <span className="spacer" />
      <span>组进度 {(b.progress * 100).toFixed(0)}%（组级）</span>
    </footer>
  );
}

function BilingualNoticeBar() {
  const b = useBilingual();
  if (b.notices.length === 0) return null;
  return (
    <div className="notices">
      {b.notices.map((n) => (
        <div key={n.id} className={`notice ${n.kind}`}>
          {n.text}
        </div>
      ))}
    </div>
  );
}
