# Builds research A: capnography, TEER + clinical app, factory safety

Everything drawn is illustrative. "Derived" marks what comes from physics or general knowledge, not from a page read here.

## Capnogram
- Phase 0 is inspiration; phases I-III are expiration: dead space, upstroke, alveolar plateau. Alpha angle sits between II and III, beta between III and the next inspiration. [Springer](https://link.springer.com/content/pdf/10.1007/BF01617719.pdf), [LITFL](https://litfl.com/capnography-waveform-interpretation/) (search extracts only; LITFL refused the full page)
- Bronchospasm: slanted upstroke, no distinct alpha angle ("shark fin"); the angle returns as it eases. [Deranged Physiology](https://derangedphysiology.com/main/cicm-primary-exam/required-reading/respiratory-system/Chapter%205593/abnormal-capnography-waveforms-and-their-interpretation)
- Curare cleft: notch in the plateau from a weak inspiratory effort during ventilation. Same source.
- Rebreathing: the baseline no longer returns to zero. Same source; [Masimo guide](https://www.masimo.com/siteassets/us/documents/pdf/plm-11098b-quick-reference-guide-capnography-waveforms-global.pdf) (search extract)

## Airway pressure
- Volume control: flow is constant and pressure is the outcome; a plateau appears only with an inspiratory pause; PEEP is the baseline. [Ontario VCV](https://ecampusontario.pressbooks.pub/mcvresource/chapter/5-5-volume-control-ventilation/)
- Pressure control: square pressure curve. [Ontario PCV](https://ecampusontario.pressbooks.pub/mcvresource/chapter/5-6-pressure-control-ventilation/)
- Peak minus plateau is the resistive pressure, so bronchospasm widens that gap. [Merck Manual](https://merckmanuals.com/professional/critical-care-medicine/respiratory-failure-and-mechanical-ventilation/overview-of-mechanical-ventilation) (search extract)
- Derived: P = PEEP + R x flow + V/C gives a step, a ramp, a drop to the pause, then exponential decay, slower with high resistance. The scene draws this.

## Self-supervised encoders
- Ventilator-waveform and biosignal work pretrains on unlabelled segments, then reuses the embeddings. [VentWaveT preprint](https://www.researchsquare.com/article/rs-11325296/v1), [HiMAE](https://arxiv.org/pdf/2510.25785) (search extracts)
- The scene shows only the general idea: a breath is cut out and lands near similar breaths. It implies no particular training objective.

## TEER
- Monolayer = resistance in parallel with cell capacitance, in series with medium and electrodes. Electrode capacitance dominates the lowest frequencies, TEER and cell capacitance the middle. [arXiv 2204.08886](https://arxiv.org/pdf/2204.08886), [Fluids Barriers CNS](https://fluidsbarrierscns.biomedcentral.com/articles/10.1186/2045-8118-10-5) (search extracts; full texts would not load)
- Saline: double-layer slope at low frequency, solution resistance at high frequency. [Metrohm AN-EIS-003](https://metrohm.com/content/metrohm/en/applications/application-notes/autolab-applikationen-anautolab/an-eis-003.download.pdf) (search extract)
- Derived: an ideal resistor is flat across the sweep. Slow current passes between cells, fast current couples through the membranes. The curve is computed from the circuit with made-up component values.

## Offloading timers
- The clock runs from ambulance arrival to transfer of care; limits are set locally. [San Diego County](https://www.sandiegocounty.gov/content/sdc/ems/transfer_of_care) (search extract)
- No limit is shown in the art. That "offloading" means ambulance handover is an assumption to check with the owner.

## Factory vision
- Polygon zones on the camera frame, boxes for person / forklift / hard hat / vest, tracked IDs, and a near miss = a person in the lane while a forklift moves. Alerts can drive a stack light or horn. [Roboflow](https://roboflow.com/blog/ai-factory-safety-program)
- Box colours (green clear, red hazard) are a drawing choice, not from a source.
