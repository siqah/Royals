/// <reference types="vite/client" />

interface PaystackHandler {
  openIframe: () => void;
}

interface Window {
  PaystackPop?: {
    setup: (options: Record<string, unknown>) => PaystackHandler;
  };
}
