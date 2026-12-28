import { handleAmapService } from '../../src/lib/nearby/amapService.mjs';

export function onRequest({ request, env }) {
  return handleAmapService(request, env);
}
