use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ScreenEdge {
    Left,
    Right,
    Top,
    Bottom,
}

#[derive(Default)]
pub struct EdgePeek {
    pub edge: Option<ScreenEdge>,
    pub hit_bounds: Vec<[f64; 4]>,
}

impl EdgePeek {
    pub fn contains(&self, x: f64, y: f64) -> bool {
        self.hit_bounds.iter().any(|&[left, top, right, bottom]| {
            (left..=right).contains(&x) && (top..=bottom).contains(&y)
        })
    }
}

/// Work area and position use a common top-left coordinate system, in physical pixels on
/// Windows and AppKit points converted to top-down coordinates on macOS.
pub fn find_edge((x, y): (f64, f64), [left, top, right, bottom]: [f64; 4], margin: f64) -> Option<ScreenEdge> {
    [
        (ScreenEdge::Left, x - left),
        (ScreenEdge::Right, right - x),
        (ScreenEdge::Top, y - top),
        (ScreenEdge::Bottom, bottom - y),
    ]
    .into_iter()
    .filter(|(_, distance)| *distance <= margin)
    .min_by(|a, b| a.1.total_cmp(&b.1))
    .map(|(edge, _)| edge)
}

pub fn dock_position(
    edge: ScreenEdge,
    [left, top, right, bottom]: [f64; 4],
    (width, height): (f64, f64),
    (x, y): (f64, f64),
) -> (f64, f64) {
    let max_x = (right - width).max(left);
    let max_y = (bottom - height).max(top);
    match edge {
        ScreenEdge::Left => (left, y.clamp(top, max_y)),
        ScreenEdge::Right => (max_x, y.clamp(top, max_y)),
        ScreenEdge::Top => (x.clamp(left, max_x), top),
        ScreenEdge::Bottom => (x.clamp(left, max_x), max_y),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_peeking_cats_accept_clicks_and_the_gap_passes_through() {
        let peek = EdgePeek {
            edge: Some(ScreenEdge::Left),
            hit_bounds: vec![[0.0, 0.14, 0.22, 0.4], [0.0, 0.54, 0.20, 0.8]],
        };
        assert!(peek.contains(0.10, 0.29));
        assert!(peek.contains(0.10, 0.63));
        assert!(!peek.contains(0.10, 0.46));
        assert!(!peek.contains(0.32, 0.63));
    }

    #[test]
    fn docks_at_the_active_display_edge_and_avoids_its_reserved_area() {
        let area = [-1600.0, -120.0, 0.0, 740.0];
        let size = (420.0, 440.0);
        for (pointer, origin, edge, expected) in [
            ((-1590.0, 200.0), (-1700.0, 110.0), ScreenEdge::Left, (-1600.0, 110.0)),
            ((-7.0, 200.0), (-220.0, 110.0), ScreenEdge::Right, (-420.0, 110.0)),
            ((-940.0, -115.0), (-1050.0, -190.0), ScreenEdge::Top, (-1050.0, -120.0)),
            ((-940.0, 771.0), (-1050.0, 600.0), ScreenEdge::Bottom, (-1050.0, 300.0)),
        ] {
            assert_eq!(find_edge(pointer, area, 20.0), Some(edge));
            assert_eq!(dock_position(edge, area, size, origin), expected);
        }
        assert_eq!(find_edge((-940.0, 430.0), area, 20.0), None);
        assert_eq!(dock_position(ScreenEdge::Right, area, size, (-150.0, 720.0)), (-420.0, 300.0));
    }
}
