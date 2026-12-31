import { HandLandmarker } from '@mediapipe/tasks-vision';

type Fileset = Parameters<typeof HandLandmarker.createFromOptions>[0];

export async function createLandmarker(files: Fileset, base: string) {
  const make = (delegate: 'GPU' | 'CPU') =>
    HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  try {
    return { landmarker: await make('GPU'), delegate: 'GPU' as const };
  } catch {
    return { landmarker: await make('CPU'), delegate: 'CPU' as const };
  }
}
