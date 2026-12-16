import type { DeskVaultApi } from '../electron/preload';

declare global {
  interface Window {
    deskVault: DeskVaultApi;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          src?: string;
          partition?: string;
          useragent?: string;
          allowpopups?: boolean;
        },
        HTMLElement
      >;
    }
  }
}

export {};
