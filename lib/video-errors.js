export class VideoError extends Error {
  constructor(message, code = 'video_failed', status = null) {
    super(message)
    this.name = 'VideoError'
    this.code = code
    this.status = status
  }
}
