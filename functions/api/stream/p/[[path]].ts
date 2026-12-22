import { handleStreamProxyRequest } from '../../../../src/lib/player/proxyCore';

export const onRequest = async (context: { request: Request }) => {
  return handleStreamProxyRequest(context.request);
};
