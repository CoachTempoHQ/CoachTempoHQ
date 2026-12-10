-- Seed additional activations, warmups, core, and cooldowns mined from prior Cathedral XC & Track workout sheets
-- Idempotent ON CONFLICT (id) DO UPDATE

INSERT INTO public.routines (id, name, category, description, exercises, sort_order) VALUES
  (
    'routine-dynamic-flex',
    'Dynamic Flex',
    'Activation',
    'Hard workout & meet day pre-run dynamic flex circuit (Cathedral XC)',
    '[
      {"id":"DF-001","order":1,"name":"Arm Circles","reps":"10","prescription":"Arm Circles x 10"},
      {"id":"DF-002","order":2,"name":"Elbow Circles","reps":"10","prescription":"Elbow Circles x 10"},
      {"id":"DF-003","order":3,"name":"Knee Circles","reps":"10 each","prescription":"Knee Circles x 10 each"},
      {"id":"DF-004","order":4,"name":"Ankle Circles","reps":"10 each","prescription":"Ankle Circles x 10 each"},
      {"id":"DF-005","order":5,"name":"Hip Circles","reps":"20 total","prescription":"Hip Circles x 20 total"},
      {"id":"DF-006","order":6,"name":"Leg Circles","reps":"10 each","prescription":"Leg Circles x 10 each"},
      {"id":"DF-007","order":7,"name":"Lunge Exchange (Mountain Climbers)","reps":"20 total","prescription":"Lunge Exchange (Mountain Climbers) x 20 total"},
      {"id":"DF-008","order":8,"name":"Hurdle Seat Lead Leg Pickups","reps":"10 each","prescription":"Hurdle Seat Lead Leg Pickups x 10 each"},
      {"id":"DF-009","order":9,"name":"Hurdle Seat Trail Leg Pickups","reps":"10 each","prescription":"Hurdle Seat Trail Leg Pickups x 10 each"},
      {"id":"DF-010","order":10,"name":"Eagles","reps":"10 each","prescription":"Eagles x 10 each"},
      {"id":"DF-011","order":11,"name":"Donkey Kicks","reps":"10 each","prescription":"Donkey Kicks x 10 each"},
      {"id":"DF-012","order":12,"name":"Leg Whips","reps":"10 each","prescription":"Leg Whips x 10 each"},
      {"id":"DF-013","order":13,"name":"Fire Hydrants","reps":"10 each","prescription":"Fire Hydrants x 10 each"}
    ]'::jsonb,
    7
  ),
  (
    'routine-xc-warmup',
    'XC Dynamic Warmup',
    'Warmup',
    '20-drill dynamic warmup progression (Cathedral XC & Distance Track)',
    '[
      {"id":"XW-001","order":1,"name":"5 Laps","reps":"5 laps","prescription":"5 Laps warmup jog"},
      {"id":"XW-002","order":2,"name":"Knee Hugs","reps":"20-30m","prescription":"Walking Knee to Chest Hugs (up on toe, foot flexed)"},
      {"id":"XW-003","order":3,"name":"Pull Backs","reps":"20-30m","prescription":"Walking Quad Pull Backs"},
      {"id":"XW-004","order":4,"name":"Cradles","reps":"20-30m","prescription":"Walking Cradles"},
      {"id":"XW-005","order":5,"name":"Scoops","reps":"20-30m","prescription":"Hamstring Scoops"},
      {"id":"XW-006","order":6,"name":"Grasspickers","reps":"20-30m","prescription":"Grasspickers / Frankenshteyns"},
      {"id":"XW-007","order":7,"name":"Gate Openers","reps":"20-30m","prescription":"Open the Gate hip circles"},
      {"id":"XW-008","order":8,"name":"Walking Lunge","reps":"20-30m","prescription":"Walking Lunges fwd (or side lunges)"},
      {"id":"XW-009","order":9,"name":"Heel High Knee","reps":"20-30m","prescription":"Walk on heels with high knee"},
      {"id":"XW-010","order":10,"name":"Ball High Knee","reps":"20-30m","prescription":"Walk on toes/ball of foot with high knee"},
      {"id":"XW-011","order":11,"name":"Inside High Knee","reps":"20-30m","prescription":"Walk on insides of feet with high knee"},
      {"id":"XW-012","order":12,"name":"Outside High Knee","reps":"20-30m","prescription":"Walk on outsides of feet with high knee"},
      {"id":"XW-013","order":13,"name":"Side Shuffle","reps":"Down & back","prescription":"Side Shuffle (down and back)"},
      {"id":"XW-014","order":14,"name":"Carioca","reps":"Down & back","prescription":"High Knee Carioca (down and back)"},
      {"id":"XW-015","order":15,"name":"A-Skips","reps":"Down & back","prescription":"A-Skips (chin to hip arm swing, flat foot strike, good posture)"},
      {"id":"XW-016","order":16,"name":"B-Skips","reps":"Down & back","prescription":"B-Skips (start in A position, down and back)"},
      {"id":"XW-017","order":17,"name":"High Knees","reps":"Down & back","prescription":"High Knee Running (down and back)"},
      {"id":"XW-018","order":18,"name":"Butt Kicks","reps":"Down & back","prescription":"Butt Kicks lifting knees (down and back)"},
      {"id":"XW-019","order":19,"name":"Toe Taps","reps":"100","prescription":"Toe Taps (50 straight, 50 outward)"},
      {"id":"XW-020","order":20,"name":"Leg Swings","reps":"10 each","prescription":"Leg Swings fwd/back & side-to-side"}
    ]'::jsonb,
    8
  ),
  (
    'routine-tf-dynamic-30',
    'T&F 30-Drill Dynamic Warmup',
    'Warmup',
    'Full 30-drill Cathedral Track & Field dynamic warmup progression',
    '[
      {"id":"TFW-001","order":1,"name":"2-3 Laps","reps":"2-3 laps","prescription":"2-3 Laps easy warmup jog"},
      {"id":"TFW-002","order":2,"name":"Lunges","reps":"20m","prescription":"Forward Walking Lunges"},
      {"id":"TFW-003","order":3,"name":"Side Lunges","reps":"20m","prescription":"Side Lunges each direction"},
      {"id":"TFW-004","order":4,"name":"Knee Hugs","reps":"20m","prescription":"Walking Knee Hugs"},
      {"id":"TFW-005","order":5,"name":"Pull Backs","reps":"20m","prescription":"Walking Quad Pull Backs"},
      {"id":"TFW-006","order":6,"name":"Franks","reps":"20m","prescription":"Frankenstein Straight-Leg Kicks"},
      {"id":"TFW-007","order":7,"name":"Grass Picks","reps":"20m","prescription":"Hamstring Grass Picks"},
      {"id":"TFW-008","order":8,"name":"Ankle Pulls","reps":"20m","prescription":"Cradle Ankle Pulls"},
      {"id":"TFW-009","order":9,"name":"Scrapers","reps":"20m","prescription":"Calf & Hamstring Scrapers"},
      {"id":"TFW-010","order":10,"name":"Marches","reps":"20m","prescription":"High-Knee Marches w/ posture"},
      {"id":"TFW-011","order":11,"name":"High Knees","reps":"20m","prescription":"High Knees"},
      {"id":"TFW-012","order":12,"name":"Glute Kicks","reps":"20m","prescription":"Glute / Butt Kicks"},
      {"id":"TFW-013","order":13,"name":"A-Skip","reps":"25m","prescription":"A-Skip rhythmic drive"},
      {"id":"TFW-014","order":14,"name":"B-Skip","reps":"25m","prescription":"B-Skip active claw-back"},
      {"id":"TFW-015","order":15,"name":"FW & BW Arm Skips","reps":"25m each","prescription":"Forward Arm Skips & Backward Arm Skips"},
      {"id":"TFW-016","order":16,"name":"BW Reach (Walk / Skip / Run)","reps":"20m each","prescription":"Backward Reach Walk, Backward Reach Skip, Backward Reach Run"},
      {"id":"TFW-017","order":17,"name":"Alt. Quick","reps":"25m","prescription":"Alternating Quick Skips"},
      {"id":"TFW-018","order":18,"name":"Hip Forward & Hip Back","reps":"20m each","prescription":"Hip Opener Forward & Hip Closer Backward"},
      {"id":"TFW-019","order":19,"name":"Carioca & Ballet","reps":"25m each","prescription":"Carioca & Ballet crossovers"},
      {"id":"TFW-020","order":20,"name":"Straight / Long Skip / Dribbles / Bound","reps":"25m each","prescription":"Straight-Leg Run, Long Skip, Ankle Dribbles, Bounds"},
      {"id":"TFW-021","order":21,"name":"Toe / Heel / Pigeon / Duck Walks","reps":"20m each","prescription":"Toe Walk, Heel Walk, Pigeon Walk, Duck Walk"},
      {"id":"TFW-022","order":22,"name":"Build Ups","reps":"2-3 x 40m","prescription":"Progressive Build-Up Strides"},
      {"id":"TFW-023","order":23,"name":"Shins / Hammys / Leg Swings","reps":"10 each","prescription":"Shin grabs, Hammy pulses & Leg Swings"}
    ]'::jsonb,
    9
  ),
  (
    'routine-hip-series',
    'Hip Series',
    'Activation',
    'Pre/post-run hip mobility & glute activation series (Cathedral XC)',
    '[
      {"id":"HS-001","order":1,"name":"Hip Rock n Roll","reps":"30s","prescription":"Hip rock n roll 30s"},
      {"id":"HS-002","order":2,"name":"Fire Hydrant","reps":"10","prescription":"Fire hydrant x 10 each"},
      {"id":"HS-003","order":3,"name":"Fire Hydrant Rotate to Elbow","reps":"10","prescription":"Fire hydrant rotate to elbow x 10 each"},
      {"id":"HS-004","order":4,"name":"Heels to Heaven","reps":"10","prescription":"Heels to heaven x 10"},
      {"id":"HS-005","order":5,"name":"Ankle on Knee - Tail Up","reps":"20s","prescription":"Ankle on knee - tail up 20s each"},
      {"id":"HS-006","order":6,"name":"Ankle on Knee - Lie Back Pretzel","reps":"30s","prescription":"Ankle on knee - lie back pretzel 30s each"},
      {"id":"HS-007","order":7,"name":"Flamingo (On Elbows)","reps":"45s","prescription":"Flamingo 45s on elbows - crawl hands out progressively"}
    ]'::jsonb,
    10
  ),
  (
    'routine-waterloo-core',
    'Waterloo Core',
    'Strength',
    '1–2 sets of 10 or 1 x 15 full-body core & strength circuit',
    '[
      {"id":"WC-001","order":1,"name":"Prisoner Squats","reps":"15","prescription":"Prisoner Squats x 15"},
      {"id":"WC-002","order":2,"name":"V-Sits","reps":"15","prescription":"V-Sits x 15"},
      {"id":"WC-003","order":3,"name":"Pushups","reps":"15","prescription":"Pushups x 15"},
      {"id":"WC-004","order":4,"name":"Back Hypers","reps":"15","prescription":"Back Hypers x 15"},
      {"id":"WC-005","order":5,"name":"Rocket Jumps","reps":"15","prescription":"Rocket Jumps x 15"},
      {"id":"WC-006","order":6,"name":"Leg Toss with a Partner","reps":"15","prescription":"Leg Toss with a partner x 15"},
      {"id":"WC-007","order":7,"name":"Rocky''s","reps":"15","prescription":"Rocky''s x 15"},
      {"id":"WC-008","order":8,"name":"Crunch","reps":"15","prescription":"Crunch x 15"},
      {"id":"WC-009","order":9,"name":"Decline Pushups","reps":"15","prescription":"Decline Pushups x 15"},
      {"id":"WC-010","order":10,"name":"Low Level Bicycle","reps":"15","prescription":"Low Level Bicycle x 15"},
      {"id":"WC-011","order":11,"name":"Prone Single-Leg Hip Extension","reps":"15","prescription":"Prone single-leg hip extension x 15 each"}
    ]'::jsonb,
    11
  ),
  (
    'routine-cathedral-cooldown',
    'Cathedral Cool Down',
    'Recovery',
    'Post-run 15s/30s stretch progression & team prayer (Cathedral XC & Track)',
    '[
      {"id":"CD-001","order":1,"name":"Chest Stretch","reps":"15s","prescription":"Chest Stretch 15s"},
      {"id":"CD-002","order":2,"name":"Arm Across","reps":"15s","prescription":"Arm Across 15s each"},
      {"id":"CD-003","order":3,"name":"Arm Behind","reps":"15s","prescription":"Arm Behind 15s each"},
      {"id":"CD-004","order":4,"name":"Grasp Behind","reps":"15s","prescription":"Grasp Behind 15s"},
      {"id":"CD-005","order":5,"name":"Straight Down Toe Touch","reps":"15s","prescription":"Straight Down 15s"},
      {"id":"CD-006","order":6,"name":"Legs Spread","reps":"15s","prescription":"Legs Spread (center / R / L) 15s"},
      {"id":"CD-007","order":7,"name":"Abductor Lunge","reps":"15s","prescription":"Abductor Lunge 15s each"},
      {"id":"CD-008","order":8,"name":"Lunge Reach","reps":"15s","prescription":"Lunge Reach 15s each"},
      {"id":"CD-009","order":9,"name":"Standing Quad","reps":"15s","prescription":"Standing Quad 15s each"},
      {"id":"CD-010","order":10,"name":"Standing Calves","reps":"15s","prescription":"Standing Calves 15s each"},
      {"id":"CD-011","order":11,"name":"Seated Groin (Butterfly)","reps":"15s","prescription":"Seated Groin 15s"},
      {"id":"CD-012","order":12,"name":"Secretary (Both Ways)","reps":"15s","prescription":"Secretary stretch (both ways) 15s each"},
      {"id":"CD-013","order":13,"name":"Hurdle Stretch","reps":"15s","prescription":"Hurdle stretch 15s each"},
      {"id":"CD-014","order":14,"name":"Seated Legs Straight","reps":"15s","prescription":"Seated Legs Straight hamstring stretch 15s"},
      {"id":"CD-015","order":15,"name":"Seated Calves","reps":"15s","prescription":"Seated Calves 15s each"},
      {"id":"CD-016","order":16,"name":"Hip Flexors","reps":"30s","prescription":"Hip Flexors 30s each leg"},
      {"id":"CD-017","order":17,"name":"Static Lunges (Hands Raised)","reps":"15s","prescription":"Static Lunges hands raised 15s each"},
      {"id":"CD-018","order":18,"name":"Partner Quad and Hamstrings","reps":"15s","prescription":"Partner Quad and Hamstrings 15s each"},
      {"id":"CD-019","order":19,"name":"Downward Dog","reps":"15s","prescription":"Downward Dog 15s"},
      {"id":"CD-020","order":20,"name":"Howl at the Moon & PRAYER","reps":"15s","prescription":"Howl at the Moon 15s → Team PRAYER"}
    ]'::jsonb,
    12
  ),
  (
    'routine-tf-recovery-hurdle',
    'Recovery Activation & Hurdle Drills',
    'Activation',
    'Recovery-day upper activation + hurdle walkover progression (CHS T&F)',
    '[
      {"id":"RH-001","order":1,"name":"Neck Rolls","reps":"10","prescription":"Slow controlled neck rolls each direction"},
      {"id":"RH-002","order":2,"name":"Arm Hugs","reps":"10","prescription":"Dynamic chest / upper-back arm hugs"},
      {"id":"RH-003","order":3,"name":"Arm Rolls","reps":"10","prescription":"Arm rolls fwd & bkwd"},
      {"id":"RH-004","order":4,"name":"Single Walkovers (Hands Up & Hands Run)","reps":"2 x 8H","prescription":"Single Walkovers Hands Up • Single Walkovers Hands Run"},
      {"id":"RH-005","order":5,"name":"Double Walkovers (Hands Up & Hands Run)","reps":"2 x 8H","prescription":"Double Walkovers Hands Up • Double Walkovers Hands Run"},
      {"id":"RH-006","order":6,"name":"Side Shuffles (Walkovers & Hands Run)","reps":"2 x 8H","prescription":"Side Shuffles Walkovers • Side Shuffles Hands Run"},
      {"id":"RH-007","order":7,"name":"Over Unders & Rock Back n Forth","reps":"2 x 8H","prescription":"Over Unders • Over Unders Rock Back n Forth"}
    ]'::jsonb,
    16
  )
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  category = EXCLUDED.category,
  description = EXCLUDED.description,
  exercises = EXCLUDED.exercises,
  sort_order = EXCLUDED.sort_order;
