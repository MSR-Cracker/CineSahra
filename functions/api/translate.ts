import { handleTranslateRequest } from '../../src/lib/translateCore';

export const onRequest = async (context: { request: Request }) => {
  return handleTranslateRequest(context.request);
};
