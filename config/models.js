// Pinned model files. Every download and every start compares them with these SHA-256 values.

const file = (name, repository, revision, source, sha256, bytes) =>
  Object.freeze({ name, url: `https://huggingface.co/${repository}/resolve/${revision}/${source}`, repository, sha256, bytes });

const DETECTOR = ['PaddlePaddle/PP-OCRv5_mobile_det_onnx', 'e6f4fa85f00e168c862bc462aebca69eef9b3d3d'];
const ENGLISH = ['PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx', '3fafbc3b5dcf93dd72add9f48368be8a3a2cd33b'];
const ARABIC = ['PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx', '14aaedcd75825982689ecf5cd64ab33ee083215a'];
const VISION = ['onnx-community/siglip2-base-patch32-256-ONNX', '7efccb86b5b6601bfe9e14326e1c11b40b68d44c'];

/** Files per detection layer. All models are published under Apache-2.0. */
export const models = Object.freeze({
  ocr: [
    file('ocrDetector.onnx', ...DETECTOR, 'inference.onnx', 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d', 4_826_518),
    file('ocrEnglish.onnx', ...ENGLISH, 'inference.onnx', 'b5f833dfc5d0eb71da397b4efa06ebeee9b431b690a47d6af40d77d8eabc557f', 7_848_423),
    file('ocrEnglish.yml', ...ENGLISH, 'inference.yml', '27e91d0582f40168aa218303c76e184bc78fa7a5d105aad0cfbad8458b441067', 3_964),
    file('ocrArabic.onnx', ...ARABIC, 'inference.onnx', '799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110', 7_998_947),
    file('ocrArabic.yml', ...ARABIC, 'inference.yml', '21368419e6c016c31db55d316d59e11c128e1913e6e6fe10287084710043d3a6', 6_165)
  ],
  visual: [
    file('vision.onnx', ...VISION, 'onnx/vision_model_uint8.onnx', '82b3e1153198db893a275b0bf08c787e88b60e3213379b2cef2efc31f9e91b9a', 95_915_855)
  ]
});
