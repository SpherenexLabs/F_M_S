import React from "react";

const makePolyline = (points, width, height) => {
	if (!points.length) return "";
	const maxY = Math.max(...points.map((p) => p.value), 1);
	const xStep = points.length > 1 ? width / (points.length - 1) : width;

	return points
		.map((point, index) => {
			const x = index * xStep;
			const y = height - (point.value / maxY) * height;
			return `${x},${y}`;
		})
		.join(" ");
};

export function MiniLineChart({ title, points, stroke = "#0b7285" }) {
	const width = 320;
	const height = 120;
	const polyline = makePolyline(points, width, height);

	return (
		<div className="chart-card">
			<h4>{title}</h4>
			{points.length ? (
				<svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
					<polyline
						fill="none"
						stroke={stroke}
						strokeWidth="3"
						points={polyline}
					/>
				</svg>
			) : (
				<p className="muted">No data yet</p>
			)}
		</div>
	);
}

export function MiniBarChart({ title, points, color = "#2f9e44" }) {
	const maxY = Math.max(...points.map((point) => point.value), 1);

	return (
		<div className="chart-card">
			<h4>{title}</h4>
			{points.length ? (
				<div className="bar-chart">
					{points.map((point, index) => (
						<div className="bar-wrap" key={`${point.label}-${index}`}>
							<div
								className="bar"
								style={{
									height: `${Math.max((point.value / maxY) * 100, 4)}%`,
									background: color,
								}}
								title={`${point.label}: ${point.value}`}
							/>
							<small>{point.label.slice(0, 4)}</small>
						</div>
					))}
				</div>
			) : (
				<p className="muted">No data yet</p>
			)}
		</div>
	);
}

export default function ChartsPanel({ children }) {
	return <section className="charts-grid">{children}</section>;
}
