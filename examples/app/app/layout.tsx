import type { Metadata } from 'next';
import type * as React from 'react';
import { THEME_SCRIPT, ThemeButton } from '@/components/theme-button.tsx';
import './globals.css';

export const metadata: Metadata = {
  title: 'tool-once example',
  description:
    'One tool definition, used by the Anthropic SDK, the OpenAI SDK, the Vercel AI SDK and MCP.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The theme script sets data-theme before hydration, so React must not compare it.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="top">
          <div className="wrap">
            <a className="brand" href="/">
              Once
            </a>
            <nav aria-label="Site">
              <a href="https://agent-stack.mr-issam-yahiaoui.workers.dev" data-keep>
                All projects
              </a>
              <a href="https://github.com/issamYahiaoui/tool-once" data-keep>
                GitHub
              </a>
            </nav>
            <ThemeButton />
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
