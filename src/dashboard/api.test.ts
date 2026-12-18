import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

// utils.js reads the stored token once, when it is first loaded, and Node has no localStorage.
// So a stand-in goes in first and the dashboard modules are loaded after it.
Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (key: string) => (key === 'gcs_access_token' ? 'test-token' : null), setItem() {}, removeItem() {} },
    configurable: true,
});
const { authenticatedFetch } = await import('./utils.js');
const { ApiClient } = await import('./api.js');

const BUCKET = 'https://storage.googleapis.com/storage/v1/b/guidance-evals/o/';
const SOURCES = ['remote', 'local', 'static', 'public'] as const;

/** Every request made by the code under test. `fetch` is replaced, so nothing leaves the process. */
const requests: { url: string, authorization: string | null }[] = [];
mock.method(globalThis, 'fetch', async (url: string | URL, options: RequestInit = {}) => {
    const headers = (options.headers ?? {}) as Record<string, string>;
    requests.push({ url: String(url), authorization: headers.Authorization ?? null });
    // Always 200: authenticatedFetch reaches for the document when it sees a 401.
    return new Response('{}', { status: 200 });
});
beforeEach(() => { requests.length = 0; });

/** The message a call fails with, or null when it succeeds. */
const failure = (call: Promise<unknown>) => call.then(() => null, (error: Error) => error.message);

/** The requests made so far, with the cache-buster's digits replaced so URLs compare exactly. */
const requestsWithoutBuster = () => requests.map(r => ({ ...r, url: r.url.replace(/([?&]t=)\d+/, '$1N') }));

test('getEvals refuses a job ID that is not a plain folder name, before any request', async () => {
    const jobIds = ['https://other-host.example/job', '//other-host.example/job', '../job', 'job/../../x', 'data:application/json,{}', '', '.hidden'];
    for (const source of SOURCES) {
        for (const jobId of jobIds) {
            const label = `${source} source, job ID ${JSON.stringify(jobId)}`;
            const message = await failure(new ApiClient(source).getEvals(jobId));
            assert.deepStrictEqual([...requests], [], `${label}: a request was sent`);
            assert.ok(message?.startsWith('Invalid job ID'), label);
        }
    }
});

test('getEvals reads a normal job from where each source keeps it', async () => {
    for (const jobId of ['nightly-2026-10-20_20-43-48-codex_cli', 'model-4.8-2026-06-10_17-23-16']) {
        const expected = {
            remote: { url: `${BUCKET}${encodeURIComponent(`${jobId}/evals.json`)}?alt=media&t=N`, authorization: 'Bearer test-token' },
            local: { url: `${jobId}/evals.json?t=N&source=local`, authorization: null },
            static: { url: `results/${jobId}/evals.json?t=N&source=static`, authorization: null },
            public: { url: `public-evals/${jobId}/evals.json?t=N`, authorization: null },
        };
        for (const source of SOURCES) {
            requests.length = 0;
            assert.deepStrictEqual(await new ApiClient(source).getEvals(jobId), {});
            assert.deepStrictEqual(requestsWithoutBuster(), [expected[source]], `${source} source`);
        }
    }
});

test('getEvals reads a remote job whose name starts with "http" from the bucket', async () => {
    await new ApiClient('remote').getEvals('http-cache-2026-01-01');
    assert.deepStrictEqual(requestsWithoutBuster(), [
        { url: `${BUCKET}${encodeURIComponent('http-cache-2026-01-01/evals.json')}?alt=media&t=N`, authorization: 'Bearer test-token' },
    ]);
});

test('authenticatedFetch sends the token to the storage host', async () => {
    await authenticatedFetch(`${BUCKET}?delimiter=/`);
    assert.deepStrictEqual(requests, [{ url: `${BUCKET}?delimiter=/`, authorization: 'Bearer test-token' }]);
});

test('authenticatedFetch refuses any other URL, before any request', async () => {
    const urls = [
        'https://other-host.example/x',
        'https://storage.googleapis.com.other-host.example/x',
        'https://storage.googleapis.com@other-host.example/x',
        'http://storage.googleapis.com/x',
        'job/evals.json',
    ];
    for (const url of urls) {
        const message = await failure(authenticatedFetch(url));
        assert.deepStrictEqual([...requests], [], `${url}: a request was sent`);
        assert.strictEqual(message, 'authenticatedFetch only reads from storage.googleapis.com', url);
    }
});
