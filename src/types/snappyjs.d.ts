declare module 'snappyjs' {
  const SnappyJS: {
    uncompress<T extends ArrayBuffer | Uint8Array>(input: T, maxLength?: number): T;
    compress<T extends ArrayBuffer | Uint8Array>(input: T): T;
  };
  export default SnappyJS;
}
