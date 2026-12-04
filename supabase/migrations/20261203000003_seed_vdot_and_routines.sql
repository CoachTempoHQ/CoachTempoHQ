-- Cathedral Distance Hub — Non-PII Seed Data (VDOT 30..70 & Team Routines)
-- Matches live DB_VDOT_Table and DB_Routines verbatim (contains zero student PII).

INSERT INTO public.vdot_table (
  vdot,
  easy_low_sec, easy_high_sec,
  tempo_low_sec, tempo_25_sec, tempo_30_sec, tempo_45_sec, tempo_high_sec,
  pace_5k_mile_sec, pace_5k_1k_sec,
  vvo2_mile_sec, vvo2_1k_sec,
  pace_3200m_sec, pace_1600m_sec, pace_800m_sec,
  race_5k_sec, race_3200m_sec, race_1600m_sec, race_800m_sec
) VALUES
  (70, 378, 428, 312, 316, 319, 325, 331, 285, 177, 278, 173, 277, 256, 229, 886, 550, 255, 114),
  (69, 382, 433, 316, 320, 323, 329, 335, 289, 180, 282, 175, 281, 261, 233, 899, 558, 259, 116),
  (68, 387, 438, 321, 325, 328, 334, 340, 293, 182, 286, 178, 285, 265, 237, 912, 566, 263, 118),
  (67, 392, 444, 325, 329, 332, 338, 344, 298, 185, 291, 181, 289, 270, 241, 926, 575, 268, 120),
  (66, 397, 449, 330, 334, 337, 342, 348, 302, 188, 295, 183, 294, 274, 243, 940, 584, 272, 121),
  (65, 402, 455, 334, 338, 341, 346, 352, 306, 191, 300, 186, 298, 279, 247, 954, 593, 277, 123),
  (64, 406, 460, 337, 341, 344, 350, 356, 310, 193, 303, 188, 302, 283, 251, 967, 601, 281, 125),
  (63, 410, 464, 340, 344, 348, 353, 359, 314, 196, 306, 190, 307, 287, 255, 980, 610, 285, 127),
  (62, 415, 469, 347, 351, 354, 360, 366, 319, 199, 312, 194, 311, 291, 260, 994, 618, 289, 129),
  (61, 419, 474, 350, 354, 358, 363, 369, 323, 202, 315, 196, 315, 295, 264, 1008, 627, 293, 131),
  (60, 424, 479, 354, 358, 361, 367, 373, 328, 205, 318, 198, 320, 299, 268, 1023, 637, 297, 133),
  (59, 429, 485, 359, 365, 368, 374, 380, 332, 207, 324, 201, 325, 304, 272, 1037, 646, 302, 135),
  (58, 434, 491, 364, 368, 371, 377, 383, 338, 211, 327, 203, 330, 308, 276, 1053, 656, 306, 137),
  (57, 440, 497, 369, 378, 381, 387, 394, 343, 214, 335, 208, 335, 313, 280, 1069, 666, 311, 139),
  (56, 446, 504, 375, 381, 385, 391, 397, 348, 217, 338, 210, 340, 318, 284, 1085, 677, 316, 141),
  (55, 452, 511, 380, 384, 388, 394, 401, 353, 220, 341, 212, 346, 323, 288, 1102, 688, 321, 143),
  (54, 459, 518, 386, 391, 395, 401, 407, 359, 224, 347, 216, 352, 326, 292, 1120, 699, 324, 145),
  (53, 466, 526, 392, 397, 401, 407, 414, 365, 228, 353, 219, 357, 332, 296, 1138, 710, 330, 147),
  (52, 462, 521, 398, 401, 405, 411, 418, 371, 231, 356, 221, 363, 338, 300, 1157, 722, 336, 149),
  (51, 469, 529, 404, 411, 415, 421, 428, 377, 235, 365, 227, 370, 346, 304, 1176, 735, 344, 151),
  (50, 477, 538, 410, 417, 421, 428, 435, 384, 239, 371, 231, 376, 352, 306, 1197, 748, 350, 152),
  (49, 485, 546, 416, 423, 428, 434, 441, 390, 244, 377, 234, 383, 358, 312, 1218, 761, 356, 155),
  (48, 493, 555, 422, 427, 431, 438, 445, 397, 248, 380, 236, 390, 365, 316, 1239, 775, 363, 157),
  (47, 502, 565, 429, 437, 442, 449, 456, 404, 252, 389, 242, 397, 372, 322, 1262, 790, 370, 160),
  (46, 511, 574, 437, 443, 448, 455, 462, 412, 257, 395, 245, 405, 379, 332, 1285, 805, 377, 165),
  (45, 520, 584, 445, 451, 455, 462, 470, 420, 262, 400, 249, 412, 387, 342, 1310, 820, 385, 170),
  (44, 530, 595, 453, 460, 465, 472, 480, 428, 267, 409, 254, 420, 394, 352, 1335, 836, 392, 175),
  (43, 540, 605, 462, 470, 475, 482, 490, 436, 272, 418, 260, 429, 403, 362, 1361, 853, 401, 180),
  (42, 550, 617, 472, 480, 485, 492, 500, 445, 278, 427, 265, 438, 411, 374, 1389, 871, 409, 186),
  (41, 561, 628, 482, 486, 491, 499, 507, 454, 284, 433, 269, 447, 420, 386, 1418, 889, 418, 192),
  (40, 572, 641, 492, 496, 501, 509, 517, 464, 290, 442, 275, 457, 429, 398, 1448, 908, 427, 198),
  (39, 584, 653, 502, 506, 511, 519, 528, 474, 296, 450, 280, 467, 440, 410, 1479, 929, 437, 204),
  (38, 596, 666, 513, 519, 524, 532, 541, 485, 302, 462, 287, 477, 450, 422, 1512, 949, 447, 210),
  (37, 609, 680, 524, 529, 534, 542, 551, 496, 309, 471, 293, 488, 461, 435, 1546, 971, 458, 216),
  (36, 623, 694, 535, 542, 547, 556, 565, 507, 316, 483, 300, 500, 472, 447, 1582, 994, 469, 222),
  (35, 637, 709, 547, 554, 559, 568, 577, 519, 324, 494, 307, 512, 484, 459, 1620, 1018, 481, 228),
  (34, 652, 725, 560, 567, 572, 582, 591, 532, 332, 506, 314, 525, 497, 471, 1659, 1044, 494, 234),
  (33, 667, 741, 573, 580, 586, 596, 605, 545, 340, 518, 323, 538, 510, 487, 1701, 1070, 507, 242),
  (32, 684, 759, 587, 595, 600, 611, 621, 559, 349, 534, 331, 552, 524, 503, 1745, 1098, 521, 250),
  (31, 701, 777, 602, 610, 615, 627, 638, 574, 358, 548, 341, 567, 538, 519, 1791, 1128, 535, 258),
  (30, 720, 796, 618, 626, 632, 645, 656, 590, 368, 559, 347, 583, 554, 543, 1840, 1159, 551, 270)
ON CONFLICT (vdot) DO UPDATE SET
  easy_low_sec = EXCLUDED.easy_low_sec,
  easy_high_sec = EXCLUDED.easy_high_sec,
  tempo_low_sec = EXCLUDED.tempo_low_sec,
  tempo_25_sec = EXCLUDED.tempo_25_sec,
  tempo_30_sec = EXCLUDED.tempo_30_sec,
  tempo_45_sec = EXCLUDED.tempo_45_sec,
  tempo_high_sec = EXCLUDED.tempo_high_sec,
  pace_5k_mile_sec = EXCLUDED.pace_5k_mile_sec,
  pace_5k_1k_sec = EXCLUDED.pace_5k_1k_sec,
  vvo2_mile_sec = EXCLUDED.vvo2_mile_sec,
  vvo2_1k_sec = EXCLUDED.vvo2_1k_sec,
  pace_3200m_sec = EXCLUDED.pace_3200m_sec,
  pace_1600m_sec = EXCLUDED.pace_1600m_sec,
  pace_800m_sec = EXCLUDED.pace_800m_sec,
  race_5k_sec = EXCLUDED.race_5k_sec,
  race_3200m_sec = EXCLUDED.race_3200m_sec,
  race_1600m_sec = EXCLUDED.race_1600m_sec,
  race_800m_sec = EXCLUDED.race_800m_sec;

INSERT INTO public.routines (id, name, category, description, exercises, sort_order) VALUES
  (
    'routine-alpha-easy',
    'Alpha Easy',
    'Activation',
    'Post-run floor & hip activation circuit (Easy days)',
    '[
      {"id":"RT-001","order":1,"name":"Push Ups & Body Squats","reps":"5","prescription":"Descending 4, 3, 2, 1"},
      {"id":"RT-003","order":2,"name":"Prone Planks","reps":"10s","prescription":"Prone Planks 10s"},
      {"id":"RT-004","order":3,"name":"Side Planks","reps":"10s","prescription":"Side Planks 10s"},
      {"id":"RT-005","order":4,"name":"Glute Bridge Raises","reps":"6","prescription":"Glute Bridge raises x 6"},
      {"id":"RT-006","order":5,"name":"Clams","reps":"6","prescription":"Clams x 6"},
      {"id":"RT-007","order":6,"name":"Reverse Clams","reps":"6","prescription":"Reverse Clams x 6"},
      {"id":"RT-008","order":7,"name":"Reverse Air Clams","reps":"6","prescription":"Reverse Air Clams x 6"},
      {"id":"RT-009","order":8,"name":"Lateral Leg Raises (In, Neutral, Out)","reps":"6","prescription":"Lateral leg raises x 6 (in, neutral, out)"},
      {"id":"RT-010","order":9,"name":"Donkey Kicks","reps":"6","prescription":"Donkey Kicks x 6"},
      {"id":"RT-011","order":10,"name":"Donkey Whips","reps":"6","prescription":"Donkey Whips x 6"},
      {"id":"RT-012","order":11,"name":"Fire Hydrants","reps":"6","prescription":"Fire Hydrants x 6"},
      {"id":"RT-013","order":12,"name":"Knee Circles Fwd","reps":"6","prescription":"Knee Circles Fwd x 6"},
      {"id":"RT-014","order":13,"name":"Knee Circles Bkwd","reps":"6","prescription":"Knee Circles Bkwd x 6"},
      {"id":"RT-015","order":14,"name":"Cat-Cow","reps":"6","prescription":"Cat-Cow x 6"}
    ]'::jsonb,
    1
  ),
  (
    'routine-alpha-hard',
    'Alpha Hard',
    'Activation',
    'Lunge matrix + floor hip/core circuit (Workout/Long days)',
    '[
      {"id":"RT-016","order":1,"name":"Fwd Lunge","reps":"10","prescription":"Fwd Lunge x 10"},
      {"id":"RT-017","order":2,"name":"Fwd Lunge with Twist","reps":"10","prescription":"Fwd Lunge with twist x 10"},
      {"id":"RT-018","order":3,"name":"Side Lunge","reps":"10","prescription":"Side Lunge x 10"},
      {"id":"RT-019","order":4,"name":"Back Side Lunge","reps":"10","prescription":"Back side Lunge x 10"},
      {"id":"RT-020","order":5,"name":"Bkwd Lunge","reps":"10","prescription":"Bkwd Lunge x 10"},
      {"id":"RT-021","order":6,"name":"Prone Planks","reps":"10s","prescription":"Prone Planks 10s"},
      {"id":"RT-022","order":7,"name":"Side Planks","reps":"10s","prescription":"Side Planks 10s"},
      {"id":"RT-023","order":8,"name":"Glute Bridge Raises","reps":"8","prescription":"Glute Bridge raises x 8"},
      {"id":"RT-024","order":9,"name":"Clams","reps":"8","prescription":"Clams x 8"},
      {"id":"RT-025","order":10,"name":"Reverse Clams","reps":"8","prescription":"Reverse Clams x 8"},
      {"id":"RT-026","order":11,"name":"Reverse Air Clams","reps":"8","prescription":"Reverse Air Clams x 8"},
      {"id":"RT-027","order":12,"name":"Lateral Leg Raises (In, Neutral, Out)","reps":"8","prescription":"Lateral leg raises x 8 (in, neutral, out)"},
      {"id":"RT-028","order":13,"name":"Donkey Kicks","reps":"8","prescription":"Donkey Kicks x 8"},
      {"id":"RT-029","order":14,"name":"Donkey Whips","reps":"8","prescription":"Donkey Whips x 8"},
      {"id":"RT-030","order":15,"name":"Fire Hydrants","reps":"8","prescription":"Fire Hydrants x 8"},
      {"id":"RT-031","order":16,"name":"Knee Circles Fwd","reps":"8","prescription":"Knee Circles Fwd x 8"},
      {"id":"RT-032","order":17,"name":"Knee Circles Bkwd","reps":"8","prescription":"Knee Circles Bkwd x 8"},
      {"id":"RT-033","order":18,"name":"Cat-Cow","reps":"8","prescription":"Cat-Cow x 8"}
    ]'::jsonb,
    2
  ),
  (
    'routine-core',
    'CORE',
    'Strength',
    'Plank & trunk stability circuit',
    '[
      {"id":"RT-034","order":1,"name":"Prone Plank & Side Plank","reps":"30s","prescription":"Prone Plank 30s & Side Plank 20s"},
      {"id":"RT-035","order":2,"name":"Bird Dog & Dead Bug","reps":"10","prescription":"Bird Dog x 10 & Dead Bug x 10"},
      {"id":"RT-036","order":3,"name":"Russian Twists","reps":"15","prescription":"Russian Twists x 15"},
      {"id":"RT-037","order":4,"name":"Bicycle Crunches","reps":"15","prescription":"Bicycle Crunches x 15"},
      {"id":"RT-038","order":5,"name":"Flutter Kicks","reps":"30s","prescription":"Flutter Kicks 30s"},
      {"id":"RT-039","order":6,"name":"Superman Hold","reps":"10","prescription":"Superman Hold x 10"}
    ]'::jsonb,
    3
  ),
  (
    'routine-hips',
    'HIPS',
    'Mobility',
    'Thursday hip mobility & glute medius series',
    '[
      {"id":"RT-048","order":1,"name":"Standing Hip Controlled Articular Rotations (CARs)","reps":"6","prescription":"Standing Hip CARs x 6 each"},
      {"id":"RT-049","order":2,"name":"Monster Band Walks (Lateral & Forward)","reps":"15 yards","prescription":"Monster Band Walks x 15yds"},
      {"id":"RT-050","order":3,"name":"Single-Leg Glute Bridges","reps":"8","prescription":"Single-Leg Glute Bridges x 8 each leg"},
      {"id":"RT-051","order":4,"name":"90/90 Hip Mobility Switches","reps":"10","prescription":"90/90 Hip Mobility Switches x 10"},
      {"id":"RT-052","order":5,"name":"Standing Fire Hydrants / Hurdle Trail Leg Circles","reps":"8","prescription":"Standing Fire Hydrants / Hurdle Circles x 8 each"}
    ]'::jsonb,
    4
  ),
  (
    'routine-barefoot',
    'Barefoot',
    'Strength',
    'Turf barefoot foot/ankle strengthening walks',
    '[
      {"id":"RT-040","order":1,"name":"Fwd Walk","reps":"","prescription":"Fwd Walk"},
      {"id":"RT-041","order":2,"name":"Bkwd Walk","reps":"","prescription":"Bkwd Walk"},
      {"id":"RT-042","order":3,"name":"Toes in Walk","reps":"","prescription":"Toes in Walk"},
      {"id":"RT-043","order":4,"name":"Toes Out Walk","reps":"","prescription":"Toes Out Walk"},
      {"id":"RT-044","order":5,"name":"Outside of Foot","reps":"","prescription":"Outside of foot"},
      {"id":"RT-045","order":6,"name":"Inside of Foot","reps":"","prescription":"Inside of Foot"},
      {"id":"RT-046","order":7,"name":"Toe Walk","reps":"","prescription":"Toe Walk"},
      {"id":"RT-047","order":8,"name":"Heel Walk","reps":"","prescription":"Heel Walk"}
    ]'::jsonb,
    5
  ),
  (
    'routine-strides',
    'Strides',
    'Speed',
    'Post-run neuromuscular turnover progression by season week',
    '[
      {"id":"RT-053","order":1,"name":"Weeks 1-3 Strides","reps":"4x20s","prescription":"4 x 20 seconds at 5k effort"},
      {"id":"RT-054","order":2,"name":"Weeks 4-6 Strides","reps":"5x20s","prescription":"5 x 20 seconds at 5k effort"},
      {"id":"RT-055","order":3,"name":"Weeks 7-10 Strides","reps":"5x20s","prescription":"5 x 20 seconds at 5k effort, speeding up to 3200m effort"},
      {"id":"RT-056","order":4,"name":"Weeks 11-13 Strides","reps":"5x20s","prescription":"5 x 20 seconds at 5k effort, speeding up to 1600m effort"},
      {"id":"RT-057","order":5,"name":"Weeks 14-16 Strides","reps":"6x20s","prescription":"6 x 20 seconds at 3200m effort, speeding up to 1600m effort"},
      {"id":"RT-058","order":6,"name":"Weeks 17-19 Strides","reps":"6x20s","prescription":"6 x 20 seconds at 3200m effort, speeding up to closing 800m effort"},
      {"id":"RT-059","order":7,"name":"Weeks 20-21 Strides","reps":"6 reps","prescription":"3 x 25 seconds at 5k, 3200m, 1600m, then 3 x 20 at closing 800m effort"},
      {"id":"RT-060","order":8,"name":"Weeks 22-24 Strides","reps":"6 reps","prescription":"3 x 25 seconds at 1600m, then 3 x 20 at closing 800m effort"}
    ]'::jsonb,
    6
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  description = EXCLUDED.description,
  exercises = EXCLUDED.exercises,
  sort_order = EXCLUDED.sort_order,
  updated_at = now();
