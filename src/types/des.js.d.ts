declare module 'des.js' {
  type DesBuffer = Buffer | Uint8Array | number[]

  type DesStream = {
    update(data: DesBuffer): number[]
    final(): number[]
  }

  type DesMode = {
    create(options: { type: 'encrypt' | 'decrypt'; key: DesBuffer; iv: DesBuffer }): DesStream
  }

  type DesCtor = new (...args: unknown[]) => unknown

  const DES: {
    DES: DesCtor
    CBC: { instantiate(cipher: DesCtor): DesMode }
    EDE: DesCtor
  }

  export default DES
}
