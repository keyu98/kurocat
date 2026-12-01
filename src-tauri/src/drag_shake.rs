use std::time::Duration;

const STROKE_POINTS: f64 = 24.0;
const MAX_STROKE_GAP: Duration = Duration::from_millis(320);
const SHAKE_WINDOW: Duration = Duration::from_millis(900);
const REQUIRED_TURNS: u8 = 3;

struct ShakeAxis {
    extremum: f64,
    direction: f64,
    turns: u8,
    first_stroke: Duration,
    last_stroke: Duration,
}

impl ShakeAxis {
    fn new(position: f64, at: Duration) -> Self {
        Self {
            extremum: position,
            direction: 0.0,
            turns: 0,
            first_stroke: at,
            last_stroke: at,
        }
    }

    fn sample(&mut self, position: f64, at: Duration) -> bool {
        if at - self.last_stroke > MAX_STROKE_GAP || at - self.first_stroke > SHAKE_WINDOW {
            *self = Self::new(position, at);
            return false;
        }

        let delta = position - self.extremum;
        if self.direction == 0.0 {
            if delta.abs() >= STROKE_POINTS {
                self.direction = delta.signum();
                self.extremum = position;
                self.first_stroke = at;
                self.last_stroke = at;
            }
        } else if delta * self.direction > 0.0 {
            self.extremum = position;
        } else if delta * self.direction <= -STROKE_POINTS {
            self.direction = -self.direction;
            self.extremum = position;
            self.last_stroke = at;
            self.turns += 1;
        }

        self.turns >= REQUIRED_TURNS
    }
}

/// Feed logical screen coordinates for one held drag. At most one shake can fire per drag.
pub(crate) struct DragShake(Option<[ShakeAxis; 2]>);

impl DragShake {
    pub(crate) fn new(x: f64, y: f64) -> Self {
        Self(Some([
            ShakeAxis::new(x, Duration::ZERO),
            ShakeAxis::new(y, Duration::ZERO),
        ]))
    }

    pub(crate) fn sample(&mut self, x: f64, y: f64, at: Duration) -> bool {
        let Some([horizontal, vertical]) = &mut self.0 else {
            return false;
        };
        if horizontal.sample(x, at) || vertical.sample(y, at) {
            self.0 = None;
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(shake: &mut DragShake, point: (f64, f64), ms: u64) -> bool {
        shake.sample(point.0, point.1, Duration::from_millis(ms))
    }

    #[test]
    fn three_clear_reversals_trigger_once_per_drag_in_any_axis() {
        for (dx, dy) in [(65.0, 0.0), (0.0, -65.0), (-32.0, 32.0)] {
            let mut shake = DragShake::new(0.0, 0.0);
            for (index, point) in [(dx, dy), (0.0, 0.0), (dx, dy)].into_iter().enumerate() {
                assert!(!sample(&mut shake, point, 110 * (index as u64 + 1)));
            }
            assert!(sample(&mut shake, (0.0, 0.0), 440));
            for index in 0..10 {
                assert!(!sample(&mut shake, (dx, dy), 550 + index * 220));
                assert!(!sample(&mut shake, (0.0, 0.0), 660 + index * 220));
            }
        }
    }

    #[test]
    fn ignores_straight_drags_small_jitter_and_slow_reversals() {
        let mut straight = DragShake::new(0.0, 0.0);
        let mut jitter = DragShake::new(0.0, 0.0);
        let mut slow = DragShake::new(0.0, 0.0);
        for index in 1..20 {
            let alternate = (index % 2) as f64;
            assert!(!sample(&mut straight, (index as f64 * 40.0, alternate * 9.0), index * 40));
            assert!(!sample(&mut jitter, (alternate * 9.0, 0.0), index * 40));
            assert!(!sample(&mut slow, (alternate * 70.0, 0.0), index * 310));
        }
    }

    #[test]
    fn can_shake_after_pausing_with_the_button_still_held() {
        let mut shake = DragShake::new(0.0, 0.0);
        assert!(!sample(&mut shake, (65.0, 0.0), 100));
        assert!(!sample(&mut shake, (65.0, 0.0), 500));
        for (x, ms) in [(0.0, 600), (65.0, 700), (0.0, 800)] {
            assert!(!sample(&mut shake, (x, 0.0), ms));
        }
        assert!(sample(&mut shake, (65.0, 0.0), 900));
    }
}
