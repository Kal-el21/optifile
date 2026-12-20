// Node tidak punya ImageData; pasang versi minimal agar kode mesin bisa dites.
if (!('ImageData' in globalThis)) {
  class ImageDataPolyfill {
    data: Uint8ClampedArray
    width: number
    height: number
    constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
      if (typeof data === 'number') {
        this.width = data
        this.height = width
        this.data = new Uint8ClampedArray(this.width * this.height * 4)
      } else {
        this.data = data
        this.width = width
        this.height = height ?? data.length / 4 / width
      }
    }
  }
  ;(globalThis as any).ImageData = ImageDataPolyfill
}
