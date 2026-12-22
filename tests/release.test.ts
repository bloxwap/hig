import {it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
it('release automation rejects publication/tag/release flags before any operation',()=>{for(const flag of ['--publish','--tag','--release']){const result=spawnSync(process.execPath,['scripts/release-dry-run.mjs',flag],{encoding:'utf8'});expect(result.status).not.toBe(0);expect(result.stderr).toContain('Dry-run only');}});
it('keeps local release automation dry-run only',()=>{
 const source=readFileSync('scripts/release-dry-run.mjs','utf8');
 expect(source).not.toContain("['publish'");
 expect(source).not.toContain("['tag'");
});
it('gates OIDC publishing on npm-release with provenance, immutable SHA checkouts, and no static npm tokens',()=>{
 const workflow=readFileSync('.github/workflows/publish.yml','utf8');
 expect(workflow).toContain('environment: npm-release');
 expect(workflow).toContain('id-token: write');
 expect(workflow).toContain('persist-credentials: false');
 expect(workflow).toContain('ref: ${{ github.sha }}');
 expect(workflow).not.toContain('ref: refs/tags/');
 expect(workflow).toContain('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"');
 expect(workflow).toContain('test "$(git rev-parse HEAD)" = "$RELEASE_SHA"');
 expect(workflow).toContain('--provenance');
 expect(workflow).not.toContain('--clobber');
 expect(workflow).not.toContain('sh.rustup.rs');
 expect(workflow).not.toContain('NPM_TOKEN');
 expect(workflow).not.toContain('NODE_AUTH_TOKEN');
});
