interface HostDeps {
  React: Record<string, unknown>;
}

const getHost = (): HostDeps['React'] => {
  const host = (globalThis as { __ANSH_INV_HOST__?: HostDeps }).__ANSH_INV_HOST__;
  if (!host?.React) {
    throw new Error('AnshInv.ivy addon requires host runtime __ANSH_INV_HOST__.React before loading.');
  }
  return host.React;
};

const R = getHost();
export default R;
export const useState = R.useState;
export const useEffect = R.useEffect;
export const useRef = R.useRef;
export const useMemo = R.useMemo;
export const useCallback = R.useCallback;
export const Fragment = R.Fragment;
export const createElement = R.createElement;
export const forwardRef = R.forwardRef;
export const memo = R.memo;

