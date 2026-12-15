/// <reference types="vite/client" />
import type { YouApi } from '../shared/types';

declare global {
  interface Window {
    you: YouApi;
  }
}

export {};
