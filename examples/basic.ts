// One tool, defined once. Run with: pnpm example
import * as z from 'zod';
import { defineTool, ToolInputError } from 'tool-once';

const getWeather = defineTool({
  name: 'get_weather',
  description: 'Current temperature for a city.',
  input: z.object({
    city: z.string().min(1).describe('City name'),
    unit: z.enum(['celsius', 'fahrenheit']).default('celsius'),
  }),
  execute: ({ city, unit }) => ({ city, unit, temperature: unit === 'celsius' ? 21 : 70 }),
});

console.log('name         ', getWeather.name);
console.log('destructive  ', getWeather.destructive);
console.log('input schema ', JSON.stringify(getWeather.inputJsonSchema));
console.log('run (valid)  ', JSON.stringify(await getWeather.run({ city: 'Paris' })));

try {
  await getWeather.run({ city: '', unit: 'kelvin' });
} catch (error) {
  if (!(error instanceof ToolInputError)) throw error;
  console.log('run (invalid)', error.code, JSON.stringify(error.issues));
}
