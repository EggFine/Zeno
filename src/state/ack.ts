/** A bare acknowledgement, which the chat assistant may leave without a reply or a task. Anything else that ends with neither is a
 *  lost request (T-12417), so the daemon hands it to the lead instead. The app waits for no answer to one (discuss.ts). */
export const isAck = (text: string) =>
  /^(ok|okay|k|thx|thanks|thank you|got it|cool|nice|好|好的|好滴|嗯|嗯嗯|哦|行|可以|收到|知道了|谢谢|多谢|辛苦了?|👍|🙏)?[\s!！。.~～,，]*$/i.test(text.trim());
