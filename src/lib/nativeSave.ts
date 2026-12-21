import { registerPlugin } from '@capacitor/core'

export interface SaveImageResult {
  /** content:// URI of the saved gallery item (Android 10+) or file:// URI. */
  uri: string
  /** Human-readable relative path, e.g. Pictures/VibeFrames/vibeframes-collage-1080px.jpg */
  path: string
}

export interface SaveImagePlugin {
  saveImage(options: { filename: string; data: string; mimeType: string }): Promise<SaveImageResult>
}

/**
 * Native Android plugin implemented in SaveImagePlugin.java. Writes the image
 * straight to the device gallery via MediaStore so saving needs no share sheet.
 */
export const SaveImage = registerPlugin<SaveImagePlugin>('SaveImage')
