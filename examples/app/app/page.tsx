import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { JsonBlock } from '@/components/json-block.tsx';
import { DEFAULT_PROMPT, runAll, sameResult } from '@/lib/run-all.ts';

// Runs the four integrations on every request (GET form, no mutation).
export const dynamic = 'force-dynamic';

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
    <main id="main" className="wrap flex flex-col gap-6 pt-15 pb-22">
      <div className="flex flex-col gap-3">
        <h1>One tool, four integrations</h1>
        <p className="lead">
          <code>get_weather</code> is defined once in <code>tools.ts</code>. Each card below sends
          the same prompt through a different SDK and shows the tool result it got back.
        </p>
      </div>

      <form className="flex gap-2" action="/">
        <Input name="prompt" defaultValue={prompt} aria-label="Prompt" />
        <Button type="submit">Run</Button>
      </form>

      <p data-testid="verdict" className={same ? 'state ok' : 'state fail'}>
        {same ? 'Same result in every SDK' : 'Results differ'}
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
              <JsonBlock title="Tool result" value={report.result} />
              <JsonBlock title="Tool call" value={report.call} />
              <JsonBlock title="Definition sent to the SDK" value={report.exported} />
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
