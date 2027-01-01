import { oci } from "@k2/cdk-lib";

// One deployment tuple: after Kura's publish workflow succeeds, replace all
// four main digests together and run `earthly +kura-image-suite` before commit.
export const KURA_IMAGES = {
  libraryManager: oci`ghcr.io/wyvernzora/kura/library-manager:main@sha256:e243fe3e0b652c1e5f318dddd093b3b8809ebc01ecf165bd95fb431a7cf97dee`,
  gateway: oci`ghcr.io/wyvernzora/kura/gateway:main@sha256:d65d4f2817eaeddfcc66dfbcf55eae57df169d088bc01697186c98e72bdd9a4f`,
  releaseIndexer: oci`ghcr.io/wyvernzora/kura/release-indexer:main@sha256:b983eee3c56a0189e38fd30113e8fcf100d0ce00443c9e7ffbed14657150a719`,
  n8nNodes: oci`ghcr.io/wyvernzora/kura/n8n-nodes:main@sha256:fbf7e268cbd635cefd1320b9078b5d032907027d5cbc2fd80eacc4fb642f3e18`,
};
