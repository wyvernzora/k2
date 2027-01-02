import { oci } from "@k2/cdk-lib";

// One deployment tuple: after Kura's publish workflow succeeds, replace all
// four main digests together and run `earthly +kura-image-suite` before commit.
export const KURA_IMAGES = {
  libraryManager: oci`ghcr.io/wyvernzora/kura/library-manager:main@sha256:d26df4055d8e5f1665fe7eb86852c30b14b00107a15ddeae504dde49b8342f42`,
  gateway: oci`ghcr.io/wyvernzora/kura/gateway:main@sha256:b10576535ada31b442d953068a3cda08fde29bc19310afecc17b397dd58d3c7a`,
  releaseIndexer: oci`ghcr.io/wyvernzora/kura/release-indexer:main@sha256:08df223454f386223a793bdbc03bfdb81bb842ac37911e2a05381bba65f03891`,
  n8nNodes: oci`ghcr.io/wyvernzora/kura/n8n-nodes:main@sha256:e6caa49864c723a16f2c9438dd140b87fca9441fb4f2a055accc7b3560f7fe31`,
};
