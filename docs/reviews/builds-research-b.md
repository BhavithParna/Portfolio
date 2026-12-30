# Builds research B: motion-onset BCI, SSVEP, suspended plant monitoring

Read 2026-12-29. "Snippet" = taken from a search result, not the full paper.

## Motion-onset VEP (mVEP / N200)
- Components P1, N2 (N200), P2. N2 is the motion-specific one, about 160-200 ms, occipito-temporal and parietal; P2 near 240 ms (snippets: [TU Berlin 2012](https://doc.ml.tu-berlin.de/bbci/publications/SchTreVenBla12.pdf), [Essex](https://repository.essex.ac.uk/39556/1/FINAL%20VERSION.PDF)).
- Robot control by N200 ([Li et al. 2015](https://www.frontiersin.org/articles/10.3389/fnsys.2014.00247/full), read): a bar scans each command picture for 150 ms, then a 70 ms break; every picture once per repetition in random order; 3-5 repetitions; a classifier decides which picture was attended. The target response peaked at about 258 ms at P3, so latency varies between studies.
- Low luminance and contrast needs: nothing flashes.
- No published mVEP quadcopter turned up; quadcopter BCIs found used motor imagery and SSVEP ([PMC6554428](https://pmc.ncbi.nlm.nih.gov/articles/PMC6554428/), snippet).

Used: one bar sweeps each arrow tile in random order; only the watched tile leaves a dip in the EEG; evidence builds over two rounds, then the drone flies. Sweeps are slowed.

## SSVEP
- Response at the flicker frequency and its harmonics; detection by spectral peak or by correlation with sine/cosine references including harmonics (snippets: [UCSD](https://sccn.ucsd.edu/~yijun/pdfs/EMBC14b.pdf), [arXiv 2011.05861](https://arxiv.org/pdf/2011.05861v2)).
- Attention usually raises the attended frequency's amplitude, with exceptions around 8-10 Hz ([2006 study](https://sites.socsci.uci.edu/~whipl/staff/sperling/PDFs/SSVEP_attn_annuli_2006.pdf), snippet).
- Relative harmonic heights were not found in a source; the falling 1st > 2nd > 3rd shape is illustrative.

Used: three patches, live spectrum over a falling background, peaks at f, 2f, 3f of the watched patch. Below it, a sweeping bar and an average that gets cleaner as epochs accumulate.

## Flicker safety
- Limit: three flashes in any second, or a small combined area (under 25% of any 10 degree field) ([WCAG 2.2, 2.3.1](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html), read).

Used: patches are tiny, fade smoothly, and run at a tenth of the labelled rate (1.2 per second at most).

## Suspended monitoring units
- SlothBot: a slow robot creeping along a cable between trees, 3D-printed weather shell, solar, moves only when needed ([Georgia Tech release](https://www.eurekalert.org/news-releases/818075), read).
- ETH FIP: cable-suspended sensor head 2-5 m above the canopy ([paper](https://connectsci.au/fp/article/44/1/154/54944/The-ETH-field-phenotyping-platform-FIP-a-cable), snippet).

Used: a carriage rolling on a sagging cable, looking down on the plants.

## Plant colour
- Excess green ExG = 2G - (R+B); green chromatic coordinate GCC = G/(R+G+B). GCC copes better with changing light ([Sonnentag 2012](https://www.uvm.edu/femc/attachments/project/1121/Sonnentagetal2012.pdf), snippet). New leaves raise GCC.

Used: R, G, B bars for the plant under the camera; green rises with growth and collapses for a felled tree.
