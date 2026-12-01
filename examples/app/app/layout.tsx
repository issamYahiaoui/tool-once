import type { Metadata } from 'next';
import type * as React from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'tool-once example',
  description:
    'One tool definition, used by the Anthropic SDK, the OpenAI SDK, the Vercel AI SDK and MCP.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
