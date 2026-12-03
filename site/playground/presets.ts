// Examples the playground opens with. Each is a `defineTool({ ... })` expression, evaluated with
// `z` and `defineTool` in scope, plus the arguments sent in every call format.

export interface Preset {
  readonly id: string;
  readonly label: string;
  readonly definition: string;
  readonly args: string;
}

const getWeather = `defineTool({
  name: 'get_weather',
  description: 'Current temperature for a city.',
  input: z.object({
    city: z.string().min(1).describe('City name, e.g. "Tokyo"'),
    unit: z.enum(['celsius', 'fahrenheit']).default('celsius'),
  }),
  execute: ({ city, unit }) => ({
    city,
    unit,
    temperature: unit === 'celsius' ? 21 : 70,
  }),
})`;

/** The example the page opens with. */
export const DEFAULT_PRESET: Preset = {
  id: 'weather',
  label: 'Weather lookup',
  definition: getWeather,
  args: '{ "city": "Tokyo" }',
};

export const PRESETS: readonly Preset[] = [
  DEFAULT_PRESET,
  {
    id: 'invalid',
    label: 'Invalid arguments',
    definition: getWeather,
    args: '{ "city": "", "unit": "kelvin" }',
  },
  {
    id: 'destructive',
    label: 'Destructive tool',
    definition: `defineTool({
  name: 'delete_file',
  description: 'Delete a file from the workspace.',
  destructive: true,
  input: z.object({
    path: z.string().startsWith('/'),
    force: z.boolean().optional(),
  }),
  execute: ({ path }) => ({ deleted: path }),
})`,
    args: '{ "path": "/tmp/report.csv" }',
  },
  {
    id: 'nested',
    label: 'Nested input',
    definition: `defineTool({
  name: 'search_flights',
  description: 'Find flights between two airports.',
  input: z.object({
    from: z.string().regex(/^[A-Z]{3}$/).describe('IATA code'),
    to: z.string().regex(/^[A-Z]{3}$/).describe('IATA code'),
    date: z.iso.date(),
    passengers: z.object({
      adults: z.number().int().min(1).max(9),
      children: z.number().int().min(0).default(0),
    }),
  }),
  execute: ({ from, to, date, passengers }) => ({
    flights: [{ number: 'TO 101', from, to, date, seats: passengers.adults + passengers.children }],
  }),
})`,
    args: '{ "from": "CDG", "to": "NRT", "date": "2027-03-14", "passengers": { "adults": 2 } }',
  },
];
