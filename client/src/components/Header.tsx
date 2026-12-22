import { ArrowLeft, Menu, PanelLeftOpen, PanelRight, Sparkles } from 'lucide-react';

export type StudioPage = 'studio' | 'media' | 'assets' | 'find-clips' | 'settings';
export type MobileTab = 'ai' | 'stage';

interface HeaderProps {
  activePage: StudioPage;
  onSelectPage: (page: StudioPage) => void;
  leftOpen: boolean;
  onToggleLeft: () => void;
  onOpenDrawer: () => void;
  rightOpen: boolean;
  onToggleRight: () => void;
  mobileTab: MobileTab;
  onSelectMobileTab: (tab: MobileTab) => void;
}

export function Header({
  activePage, onSelectPage, leftOpen, onToggleLeft, onOpenDrawer,
  rightOpen, onToggleRight, mobileTab, onSelectMobileTab,
}: HeaderProps) {
  const studio = activePage === 'studio';
  const preview = mobileTab === 'stage';
  return (
    <header className="h-16 shrink-0 px-4 sm:px-6 border-b border-white/8 flex items-center gap-3">
      <button className="lg:hidden" aria-label="Open navigation" onClick={onOpenDrawer}><Menu size={20} /></button>
      {!leftOpen && <button className="hidden lg:block" title="Open sidebar" onClick={onToggleLeft}><PanelLeftOpen size={18} /></button>}
      {studio ? <Sparkles className="hidden sm:block text-violet-400" size={18} /> :
        <button title="Back to studio" onClick={() => onSelectPage('studio')}><ArrowLeft size={18} /></button>}
      <h1 className="font-semibold tracking-tight text-[15px]">
        {studio ? 'AI Director' : activePage === 'media' ? 'Media Library' : activePage === 'assets' ? 'Assets Library' : activePage === 'settings' ? 'Settings' : 'Find Clips'}
      </h1>
      {studio && <>
        <button className="preview-toggle hidden lg:flex" aria-pressed={rightOpen} onClick={onToggleRight}>
          <PanelRight size={16} />{rightOpen ? 'Hide preview' : 'Preview'}
        </button>
        <button className="preview-toggle flex lg:hidden" onClick={() => onSelectMobileTab(preview ? 'ai' : 'stage')}>
          <PanelRight size={16} />{preview ? 'Chat' : 'Preview'}
        </button>
      </>}
    </header>
  );
}
