# Vein npm releases

**[Release hold active](../RELEASE_HOLD.md).** Only local preparation and verification are permitted while the hold exists. Publication instructions below apply after the hold has been lifted.

The source checkout stays private to npm. The public package uses the `vein` CLI and the `vein-engine` import. The release script stages a separate manifest with only runtime dependencies. Vein uses the [Apache License 2.0](../LICENSE). Both the checkout and staged manifest declare `Apache-2.0`. The archive includes the [Vein attribution](../NOTICE) and separate third-party notices. The performance release hold keeps the package private independently of its license.

## Prepare a beta

Use Node.js 26, the [Blood toolchain](guide.md#native-and-webassembly-tests) and the locked dependency tree. For a byte-identical rebuild use Debian 13 with Clang and LLD 19.1.7, matching the Linux release gate. Update the version in `VERSION`, the npm manifest and lockfile, `src/package.blood`, the homepage and examples together. Review the WASM before replacing the bundled file if it changed.

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
npm audit --omit=dev --audit-level=high
npm run gate
npm run test:wasm
npm run test:production
npm run test:types
npm run pack:beta
VEIN_AUDIT=1 npm run test:package
~~~

Review the complete list of files and SHA-512 integrity in `build/npm/manifest.json`. The consumer test installs this exact archive outside the repository. Development CI tests the Linux-built archive on Linux, Windows and macOS. The package includes LinkeDOM with an ISC notice. Its parser dependencies are pinned directly because dependency overrides only apply in the root project. Koffi and the shared library are for native development. npm uses bundled Blood WASM.

## First publication

Check that the archive contains the current `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.txt` and declares `Apache-2.0`. Rebuild after changing metadata. Run `VEIN_REQUIRE_PUBLIC=1 VEIN_AUDIT=1 npm run test:package` and check the dry run. Only proceed with the intended npm account and the exact reviewed archive.

~~~sh
archive="build/npm/vein-engine-$(cat VERSION).tgz"
npm publish "$archive" --access public --tag beta --ignore-scripts --dry-run
npm whoami --registry=https://registry.npmjs.org/
~~~

For an unclaimed name, an authorized maintainer can bootstrap from an authenticated environment with `npm publish "$archive" --access public --tag beta --ignore-scripts --registry=https://registry.npmjs.org/` and complete npm's second factor. Check the registry name, owner, beta tag and integrity. If already claimed, confirm ownership before proceeding. Never put login credentials in the repository.

## Subsequent betas

Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) for `cosmospan/vein`, workflow `npm-beta.yml` and environment `npm-beta`. Configure required reviewers for this environment in GitHub. On main, dispatch **Publish npm beta** with the exact beta version. The workflow repeats the build and tests, downloads the tested artifact, checks integrity, and publishes with OIDC and provenance. The only job that receives an ID token runs no project or package scripts. Website deployment uses a separate workflow triggered by GitHub Releases.

~~~sh
npm view vein-engine dist-tags
npm view "vein-engine@$(cat VERSION)" dist.integrity
npx --yes vein-engine@beta doctor
~~~

Compare the integrity to the manifest. If the registry is slow to reflect a publication, check the version before retrying. Never reuse a published version. If a beta fails, deprecate the affected version and move the beta tag to a previously verified version, or publish a corrected beta. Keep `latest` for stable releases.
