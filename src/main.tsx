import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import './app.css';
import './ideas/ideas.css';
import App from './App';
import { pickLang, setLang } from './lib/lang';

const Evidence = React.lazy(() => import('./ui/Evidence'));
// Ideas being tried out, one page each. English only until one is chosen.
const PAGES: Record<string, React.LazyExoticComponent<() => React.JSX.Element>> = {
  '/evidence': Evidence, '/licenses': React.lazy(() => import('./ui/Licenses')), '/today': React.lazy(() => import('./ideas/Today')), '/summers': React.lazy(() => import('./ideas/Summers')), '/home': React.lazy(() => import('./ideas/Home')),
  '/town': React.lazy(() => import('./ideas/Town')), '/scorecard': React.lazy(() => import('./ideas/Scorecard')),
};
const Page = PAGES[window.location.pathname.replace(/\/$/, '')];
const page = Page ? <React.Suspense fallback={null}><Page /></React.Suspense> : null;

const start = () => ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{page ?? <App />}</React.StrictMode>);
// These pages are English only.
if (page) start(); else setLang(pickLang()).then(start);
