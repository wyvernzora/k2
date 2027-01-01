import { oci } from "@k2/cdk-lib";

// One deployment tuple: after Kura's publish workflow succeeds, replace all
// four main digests together and run `earthly +kura-image-suite` before commit.
export const KURA_IMAGES = {
  libraryManager: oci`ghcr.io/wyvernzora/kura/library-manager:main@sha256:7a9e6f11e64dd107efcbe8ef4ac62fc13ad6096c522657a3ba6792d44c29488c`,
  gateway: oci`ghcr.io/wyvernzora/kura/gateway:main@sha256:ab3f5e3b8966815149d564d7b5c7c301e09ffd5012893a556b4ccf50182f12f9`,
  releaseIndexer: oci`ghcr.io/wyvernzora/kura/release-indexer:main@sha256:fae187c79ad808b6ee670495a1a9109a52ea7c5d6e40db51de555bf680dc8fa7`,
  n8nNodes: oci`ghcr.io/wyvernzora/kura/n8n-nodes:main@sha256:ebbb61e7914b7f482503c9e6829a4f7369d024197ed2b60cec47aff96d169ec3`,
};
