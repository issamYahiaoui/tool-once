import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { DEFAULT_PROMPT, runAll, sameResult } from '@/lib/run-all.ts';

// Runs the four integrations on every request (GET form, no mutation).
export const dynamic = 'force-dynamic';

function Json({ value }: { value: unknown }) {
  return (
    <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ prompt?: string }>;
}) {
  const { prompt: raw } = await searchParams;
  const trimmed = raw?.trim().slice(0, 200) ?? '';
  const prompt = trimmed === '' ? DEFAULT_PROMPT : trimmed;
  const reports = await runAll(prompt);
  const same = sameResult(reports);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">🧰 Once: one tool, four integrations</h1>
        <p className="text-muted-foreground">
          <code>get_weather</code> is defined once in <code>tools.ts</code>. Each card below sends
          the same prompt through a different SDK and shows the tool result it got back.
        </p>
      </header>

      <form className="flex gap-2" action="/">
        <Input name="prompt" defaultValue={prompt} aria-label="Prompt" />
        <Button type="submit">Run</Button>
      </form>

      <p
        data-testid="verdict"
        className={same ? 'font-medium text-primary' : 'font-medium text-red-600'}
      >
        {same ? '✓ Same result in every SDK' : '✗ Results differ'}
      </p>

      <section className="grid gap-4 md:grid-cols-2">
        {reports.map((report) => (
          <Card key={report.sdk} data-testid="report">
            <CardHeader>
              <CardTitle>{report.sdk}</CardTitle>
              <CardDescription>
                {report.mode === 'fake' ? 'fake provider (no API key set)' : report.mode} ·{' '}
                {report.ms} ms
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {report.answer ? <p className="italic">“{report.answer}”</p> : null}
              <div>
                <div className="mb-1 text-muted-foreground">Tool result</div>
                <Json value={report.result} />
              </div>
              <details>
                <summary className="cursor-pointer text-muted-foreground">Tool call</summary>
                <Json value={report.call} />
              </details>
              <details>
                <summary className="cursor-pointer text-muted-foreground">
                  Definition sent to the SDK
                </summary>
                <Json value={report.exported} />
              </details>
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
