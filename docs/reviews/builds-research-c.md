# Builds research C: reaction timer, rehab, helmet

Marked (snippet) where only a search extract was read, not the page.

## Visual reaction time
- Large study (N = 1,469): mean simple visual RT 231 ms, 213 ms after removing 17.8 ms of display and mouse delay; stimuli spaced at random 1.0-1.8 s; only 110-1000 ms counted as valid. [Woods et al. 2015](https://www.frontiersin.org/journals/human-neuroscience/articles/10.3389/fnhum.2015.00131/full)
- Hardware and software delay can add up to 100 ms, so a browser reading runs slow (snippet, same paper).
- The psychomotor vigilance task uses random 2-10 s gaps, calls a press before the stimulus a false start, and a response over 500 ms a lapse (snippet). [Basner & Dinges 2011](https://www.med.upenn.edu/uep/assets/user-content/documents/Basner2011-MaximizingsensitivtyofthePVTtosleeploss.pdf)
- Used: random 1.4-3.9 s wait, a press before the light or under 100 ms is "Too soon", over 1.5 s is a miss, 10 trials (the photo reads "Trial 2 of 10"). `performance.now()` is taken in the frame that draws the light and again in the press; display delay is not removed.

## Wearable, gamified therapy for cerebral palsy
- A data-glove system used three games: wrist flexion/extension, side-to-side wrist deviation, and gross grip. It was tested on ten healthy children, not children with CP (snippet). [J NeuroEng Rehabil 2025](https://link.springer.com/article/10.1186/s12984-025-01742-5)
- Reviews: wearables look promising where practice is task-specific and gives feedback; evidence is thin (snippet). [Scoping review](https://pmc.ncbi.nlm.nih.gov/articles/PMC12635914/)
- PlayCuff trial pairs a sensorised wrist orthosis with exergames for ages 4-8 (snippet). [NCT07933289](https://clinicaltrials.gov/study/NCT07933289)
- Used: a hand opening and closing, a bird that follows it, immediate reward. This movement is our generic choice: the CV does not name the sensor or the exercise. No failure state.

## Crash detection
- One smart-helmet patent looks for a low-g fall, then an impact, then stillness, as successive checks (snippet). [US 10897947](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/10897947)
- A student project used an 8 g threshold (snippet). [WPI](https://dgtl-web-p-u01.wpi.edu/downloads/qz20sw961?locale=en)
- Lab helmet impacts are far larger and very short: ECE 22.05 caps the headform at 275 g (snippet). [SHARP / DfT](https://sharp.dft.gov.uk/wp-content/themes/sharp2017/pdfs/Motorcycle-Helmets-Test-and-Assessment-Protocol-Prove-Out-Final-Report.pdf)
- Used: road buzz, a brief dip, one spike past a dashed threshold, a flat line, then the alert. No g values shown.

## Alcohol sensing
- MQ-3: heated SnO2 whose conductivity rises with alcohol, so output voltage rises; needs a long preheat (24 h or more, by datasheet) (snippet). [Datasheet](https://www.pololu.com/file/0J310/MQ3.pdf)
- Used: a level that rises with a breath and decays slowly, against a limit mark. The photo shows a small blue board at the mouth; its exact part is not confirmed.

## From the photos
- Timer: clear box in two hands, USB lead at the top, green 16x2 LCD, light at its right, chip and loose wires, red and green LEDs.
- Helmet: red shell with peak facing left, dark trim, striped band, sensor board on a strip at the mouth, boards at the back (controller, "MPU-6050", a blue square module that looks like GPS).
