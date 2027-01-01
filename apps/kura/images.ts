import { oci } from "@k2/cdk-lib";

// One deployment tuple: after Kura's publish workflow succeeds, replace all
// four main digests together and run `earthly +kura-image-suite` before commit.
export const KURA_IMAGES = {
  libraryManager: oci`ghcr.io/wyvernzora/kura/library-manager:main@sha256:04d8ceea9a17856921184aa6ee192adae17a57654e0a56e598c89781f7f1356b`,
  gateway: oci`ghcr.io/wyvernzora/kura/gateway:main@sha256:29646c702b6368c091bd0066c918d4d1df0432d6c8bfc3bffb14a2d960c656f4`,
  releaseIndexer: oci`ghcr.io/wyvernzora/kura/release-indexer:main@sha256:e25f3bca97a0dafb75454bc7566b887d5c7b671ec6766a558ec139b998d08214`,
  n8nNodes: oci`ghcr.io/wyvernzora/kura/n8n-nodes:main@sha256:a907e7e5970732e0699175fdf611adbf151c87cd2be705695491c810c833e984`,
};
