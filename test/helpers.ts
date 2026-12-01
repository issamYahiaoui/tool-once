/** A `fetch` that records request bodies and answers with canned JSON responses, in order. */
export function fakeFetch(...responses: unknown[]) {
  const bodies: unknown[] = [];
  const fetch = (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    bodies.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as unknown);
    const next = responses.shift();
    if (next === undefined) throw new Error('fakeFetch: no response left');
    return Promise.resolve(
      new Response(JSON.stringify(next), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
  };
  return { fetch, bodies };
}

export async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the promise to reject');
}
