// The one tool file. Every SDK in this app, and the MCP server, imports from here.
import * as z from 'zod';
import { defineTool } from 'tool-once';

const CONDITIONS = ['sunny', 'cloudy', 'rainy', 'windy'] as const;

export const getWeather = defineTool({
  name: 'get_weather',
  description: 'Current weather for a city. Deterministic demo data, not a real forecast.',
  input: z.object({
    city: z.string().trim().min(1).describe('City name, e.g. "Paris"'),
    unit: z.enum(['celsius', 'fahrenheit']).default('celsius'),
  }),
  execute: ({ city, unit }) => {
    const seed = Array.from(city.toLowerCase(), (char) => char.charCodeAt(0)).reduce(
      (a, b) => a + b,
      0,
    );
    const celsius = (seed % 30) + 2;
    return {
      city,
      unit,
      temperature: unit === 'celsius' ? celsius : Math.round((celsius * 9) / 5 + 32),
      conditions: CONDITIONS[seed % CONDITIONS.length] ?? 'sunny',
    };
  },
});

export const tools = [getWeather];
