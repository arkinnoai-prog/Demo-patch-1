// marked 4.0.0 (deliberately outdated — SCA target) does not ship usable type
// declarations, so we provide a minimal ambient one for the single call we make.
declare module 'marked' {
  interface MarkedFn {
    (src: string): string;
    parse(src: string): string;
  }
  export const marked: MarkedFn;
  export function parse(src: string): string;
}
