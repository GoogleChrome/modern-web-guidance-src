import { parseArgs } from 'node:util';
import { cBold, cRed } from '../../core/colors.ts';
import { originRemoteUrl, repoFromRemoteUrl, requestPagesDeployment } from './publish.ts';
import {
  LEGACY_SCAN_GCS_BUCKET,
  publishLegacyScan,
  resolveLegacyScanPublishPaths,
} from './publish-legacy-scan.ts';

/**
 * CLI: publish the Legacy Code Scan exports:
 *   1. Public tier (`legacy-scan-public.json`) -> `gh-pages` branch at `legacy-scan/data.json`
 *      (lease-protected, leaving `public-evals/` and dashboard assets untouched), optionally
 *      requesting a Pages deployment via `deploy-pages` repository event.
 *   2. Signed-in tier (`legacy-scan-signed-in.json`) -> `gs://guidance-evals/legacy-scan/signed-in.json`.
 *
 * Examples:
 *   pnpm run legacy-scan:publish --exports-dir /path/to/exports --dry-run
 *   pnpm run legacy-scan:publish --exports-dir /path/to/exports
 *   pnpm run legacy-scan:publish --public path/to/legacy-scan-public.json --signed-in path/to/legacy-scan-signed-in.json
 */

function usage(): string {
  return [
    'Usage: publish-legacy-scan-cli.ts [options]',
    '',
    'Options:',
    '  --public <path>          Path to legacy-scan-public.json (publishes to gh-pages:legacy-scan/data.json)',
    '  --signed-in <path>       Path to legacy-scan-signed-in.json (uploads to gs://<bucket>/legacy-scan/signed-in.json)',
    '  --exports-dir <dir>      Directory containing legacy-scan-public.json and legacy-scan-signed-in.json',
    '  --dry-run                Validate inputs and report targets without pushing or uploading',
    '  --no-dispatch            Push to gh-pages without requesting a Pages deployment',
    `  --bucket <name>          GCS bucket name (default: ${LEGACY_SCAN_GCS_BUCKET})`,
    '  --repo-url <url>         Git remote URL for gh-pages (default: origin)',
    '  --message <msg>          Commit message on gh-pages',
    '  -h, --help               Show this help message',
  ].join('\n');
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      public: { type: 'string' },
      'signed-in': { type: 'string' },
      'exports-dir': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      dispatch: { type: 'boolean', default: true },
      bucket: { type: 'string', default: LEGACY_SCAN_GCS_BUCKET },
      'repo-url': { type: 'string' },
      message: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowNegative: true,
  });

  if (values.help) {
    console.log(usage());
    return 0;
  }

  const { publicPath, signedInPath } = resolveLegacyScanPublishPaths({
    ...(values.public ? { publicPath: values.public } : {}),
    ...(values['signed-in'] ? { signedInPath: values['signed-in'] } : {}),
    ...(values['exports-dir'] ? { exportsDir: values['exports-dir'] } : {}),
  });

  const result = await publishLegacyScan({
    publicPath,
    signedInPath,
    dryRun: values['dry-run'],
    bucketName: values.bucket,
    ...(values['repo-url'] ? { repoUrl: values['repo-url'] } : {}),
    ...(values.message ? { message: values.message } : {}),
  });

  if (result.dryRun) {
    if (result.publicResult) {
      console.log(
        `[dry-run] public: ${publicPath} (${result.publicResult.ruleCount} rules, ${result.publicResult.bytes} bytes) -> gh-pages:${result.publicResult.targetPath}`,
      );
    }
    if (result.signedInResult) {
      console.log(
        `[dry-run] signed-in: ${signedInPath} (${result.signedInResult.ruleCount} rules, ${result.signedInResult.bytes} bytes) -> gs://${result.signedInResult.bucketName}/${result.signedInResult.objectPath}`,
      );
    }
    console.log(cBold('dry run: nothing pushed or uploaded'));
    return 0;
  }

  if (result.publicResult) {
    if (result.publicResult.published) {
      console.log(
        cBold(
          `published ${result.publicResult.ruleCount} public rules (${result.publicResult.bytes} bytes) to gh-pages:${result.publicResult.targetPath}`,
        ),
      );
      if (values.dispatch) {
        const repo = repoFromRemoteUrl(values['repo-url'] ?? originRemoteUrl());
        console.log(cBold(`requesting a Pages deployment for ${repo}...`));
        requestPagesDeployment(repo);
        console.log(cBold('request sent; GitHub does not confirm that a deployment started, so check the Deploy Pages workflow runs'));
      }
    } else {
      console.log(cBold(`gh-pages:${result.publicResult.targetPath} already matches; no push needed`));
    }
  }

  if (result.signedInResult) {
    console.log(
      cBold(
        `uploaded ${result.signedInResult.ruleCount} signed-in rules (${result.signedInResult.bytes} bytes) to gs://${result.signedInResult.bucketName}/${result.signedInResult.objectPath}`,
      ),
    );
  }

  return 0;
}

main().then(
  code => process.exit(code),
  err => {
    console.error(cRed(err instanceof Error ? err.stack ?? err.message : String(err)));
    process.exit(1);
  },
);
