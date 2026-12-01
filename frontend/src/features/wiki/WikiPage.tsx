import { useState } from 'react';
import { post } from '@/bridge/host';
import { useI18n } from '@/i18n/context';
import { useAppStore } from '@/stores/appStore';
import { ArrowLeftIcon, ExternalLinkIcon, RefreshIcon } from '@/ui/icons';
import './wiki.css';

const WIKI_URL = 'https://wiki.biligame.com/starengine/%E9%A6%96%E9%A1%B5';

export function WikiPage() {
  const { ts } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const [reloadNonce, setReloadNonce] = useState(0);

  return (
    <div className="wiki-page">
      <div className="wiki-top-toolbar">
        <div className="wiki-toolbar-left">
          <button
            type="button"
            className="v2-btn line sm"
            onClick={() => navigate('home')}
          >
            <ArrowLeftIcon />
            <span>{ts('返回大厅')}</span>
          </button>
          <div className="wiki-title-info">
            <h2>{ts('吉星派对 · BWiki 维基攻略')}</h2>
            <span className="wiki-url-badge">wiki.biligame.com/starengine</span>
          </div>
        </div>
        <div className="wiki-toolbar-right">
          <button
            type="button"
            className="v2-btn line sm"
            title={ts('重新载入维基页面')}
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            <RefreshIcon />
            <span>{ts('刷新')}</span>
          </button>
          <button
            type="button"
            className="v2-btn primary sm"
            title={ts('在系统默认浏览器中打开')}
            onClick={() => post({ type: 'openBrowser', url: WIKI_URL })}
          >
            <ExternalLinkIcon />
            <span>{ts('浏览器打开')}</span>
          </button>
        </div>
      </div>

      <div className="wiki-frame-container">
        <iframe
          key={reloadNonce}
          className="wiki-iframe"
          src={WIKI_URL}
          title={ts('游戏维基（Starengine Wiki）')}
          allowFullScreen
        />
      </div>
    </div>
  );
}
