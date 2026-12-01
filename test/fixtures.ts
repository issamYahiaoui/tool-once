import * as z from 'zod';
import { defineTool } from '../src/index.js';

export const getWeather = defineTool({
  name: 'get_weather',
  description: 'Current temperature for a city.',
  input: z.object({
    city: z.string().min(1).describe('City name, e.g. "Paris"'),
    unit: z.enum(['celsius', 'fahrenheit']).default('celsius'),
  }),
  execute: ({ city, unit }) => ({ city, unit, temperature: unit === 'celsius' ? 21 : 70 }),
});

export const deleteFile = defineTool({
  name: 'delete_file',
  description: 'Delete a file permanently.',
  input: z.object({ path: z.string() }),
  destructive: true,
  execute: async ({ path }) => Promise.resolve(`deleted ${path}`),
});
