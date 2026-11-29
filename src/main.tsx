import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { store } from './state/readerStore';
import { bilingualStore } from './state/bilingualStore';
import './styles.css';

void store.init();
void bilingualStore.init();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
