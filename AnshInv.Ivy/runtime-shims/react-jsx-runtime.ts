interface HostJsx {
  jsxRuntime: {
    jsx: unknown;
    jsxs: unknown;
    Fragment: unknown;
  };
}

const host = (globalThis as { __ANSH_INV_HOST__?: HostJsx }).__ANSH_INV_HOST__;
if (!host?.jsxRuntime) {
  throw new Error('AnshInv.ivy addon requires host runtime __ANSH_INV_HOST__.jsxRuntime before loading.');
}

export const jsx = host.jsxRuntime.jsx;
export const jsxs = host.jsxRuntime.jsxs;
export const Fragment = host.jsxRuntime.Fragment;

