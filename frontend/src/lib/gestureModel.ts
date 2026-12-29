import { GESTURES, type Gesture } from './gestures'

export type SavedModel = {
  labels: string[]
  unseen_person_accuracy: number | null
  layers: { units: number; activation: 'relu' | 'softmax'; kernel: number[][]; bias: number[] }[]
}
export type Classifier = { accuracy: number | null; classify: (features: number[]) => Gesture }

const MIN_CONFIDENCE = 0.8

/** Rebuild the network trained by ml/train.py in TensorFlow.js. */
export async function buildClassifier(saved: SavedModel): Promise<Classifier> {
  if (!saved.labels.every((l) => (GESTURES as readonly string[]).includes(l))) throw new Error('Unknown gesture label')
  const [tf, layers] = await Promise.all([
    import('@tensorflow/tfjs-core'),
    import('@tensorflow/tfjs-layers'),
    import('@tensorflow/tfjs-backend-cpu'), // the network is tiny, so the CPU is quickest
  ])
  await tf.setBackend('cpu')
  await tf.ready()
  const model = layers.sequential({
    layers: saved.layers.map((l, i) =>
      layers.layers.dense({ units: l.units, activation: l.activation, ...(i === 0 && { inputShape: [l.kernel.length] }) }),
    ),
  })
  model.setWeights(saved.layers.flatMap((l) => [tf.tensor2d(l.kernel), tf.tensor1d(l.bias)]))
  return {
    accuracy: saved.unseen_person_accuracy,
    classify(features) {
      const scores = tf.tidy(() => (model.predict(tf.tensor2d([features])) as import('@tensorflow/tfjs-core').Tensor).dataSync())
      const best = scores.indexOf(Math.max(...scores))
      return scores[best] >= MIN_CONFIDENCE ? (saved.labels[best] as Gesture) : 'none'
    },
  }
}

/** Null when no trained model has been added yet. */
export async function loadClassifier(): Promise<Classifier | null> {
  try {
    const reply = await fetch('/models/gesture.json')
    if (!reply.ok || !reply.headers.get('content-type')?.includes('json')) return null
    return await buildClassifier(await reply.json())
  } catch (error) {
    console.warn('The trained gesture model could not be loaded. Using rules.', error)
    return null
  }
}
