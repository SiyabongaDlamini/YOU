import React from 'react';
import ReactDOM from 'react-dom/client';
import type { WidgetId } from '../shared/types';
import App from './App';
import { DesktopWidgetShell } from './components/DesktopWidgetShell';
import './index.css';

const VALID_WIDGETS: WidgetId[] = [
  'goal-compass',
  'today-tasks',
  'mini-mandala',
  'streak-pulse',
  'next-reminders',
  'micro-journal',
];

const params = new URLSearchParams(window.location.search);
const widgetParam = params.get('widget') as WidgetId | null;
const isWidgetWindow = Boolean(widgetParam && VALID_WIDGETS.includes(widgetParam));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isWidgetWindow && widgetParam ? <DesktopWidgetShell widgetId={widgetParam} /> : <App />}
  </React.StrictMode>
);
