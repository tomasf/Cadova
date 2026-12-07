import Foundation
import Manifold3D

/// A flag for each end of an open edge chain.
internal struct ChainEndFlags: Hashable {
    var start = false
    var end = false

    var any: Bool { start || end }
}

internal extension EdgeExtractor {
    /// How far a mesh vertex may stray from an end plane, relative to its distance from the
    /// endpoint, and still count as lying in that plane.
    private static let endPlaneTolerance = 1e-7

    /// Which of the candidate ends of each edge are free: the body lies entirely on the edge's
    /// own side of the plane through the endpoint, perpendicular to the edge, so nothing
    /// continues past it.
    ///
    /// A box's vertical edge ending at its bottom face has a free end there. An edge of a block
    /// standing on a plate doesn't have a free end where it meets the plate, because the plate
    /// continues past that end.
    ///
    /// Only ends flagged in `candidates` (parallel to `edges`) are examined; when none are, the
    /// mesh isn't read at all. Closed edges and endpoints that aren't vertices of the mesh never
    /// count as free.
    static func freeEnds(of edges: [FoundEdge], candidates: [ChainEndFlags], in manifold: Manifold) -> [ChainEndFlags] {
        var endpoints: Set<Vector3D> = []
        for (edge, candidate) in zip(edges, candidates) where !edge.isClosed {
            if candidate.start, let first = edge.segments.first { endpoints.insert(first.start) }
            if candidate.end, let last = edge.segments.last { endpoints.insert(last.end) }
        }
        guard !endpoints.isEmpty else { return edges.map { _ in ChainEndFlags() } }

        let mesh = manifold.meshGL()
        let vertices = mesh.vertices
        let triangles = mesh.triangles

        // Match endpoints against vertices once, so the triangle pass below only does index
        // lookups. A position can occur at several vertex indices in the mesh.
        var endpointSlot = [Int](repeating: -1, count: vertices.count)
        var slotForEndpoint: [Vector3D: Int] = [:]
        for (vertexIndex, vertex) in vertices.enumerated() where endpoints.contains(vertex) {
            let slot = slotForEndpoint[vertex] ?? slotForEndpoint.count
            slotForEndpoint[vertex] = slot
            endpointSlot[vertexIndex] = slot
        }

        var incidentTriangles = [[Int]](repeating: [], count: slotForEndpoint.count)
        for (triangleIndex, triangle) in triangles.enumerated() {
            for vertexIndex in [triangle.a, triangle.b, triangle.c] {
                let slot = endpointSlot[vertexIndex]
                if slot >= 0 { incidentTriangles[slot].append(triangleIndex) }
            }
        }

        // Every triangle touching the endpoint must stay behind the end plane. One lying in the
        // plane must face outward, or the body continues on the far side of it.
        func isFree(_ endpoint: Vector3D, outward: Vector3D) -> Bool {
            guard let slot = slotForEndpoint[endpoint], !incidentTriangles[slot].isEmpty else { return false }
            for triangleIndex in incidentTriangles[slot] {
                let triangle = triangles[triangleIndex]
                let corners = [vertices[triangle.a], vertices[triangle.b], vertices[triangle.c]]
                var liesInPlane = true
                for corner in corners {
                    let offset = corner - endpoint
                    let along = offset ⋅ outward
                    let tolerance = offset.magnitude * endPlaneTolerance
                    if along > tolerance { return false }
                    if along < -tolerance { liesInPlane = false }
                }
                if liesInPlane {
                    let normal = (corners[1] - corners[0]) × (corners[2] - corners[0])
                    if normal.magnitude > 0, normal ⋅ outward <= 0 { return false }
                }
            }
            return true
        }

        return zip(edges, candidates).map { edge, candidate in
            guard !edge.isClosed, let first = edge.segments.first, let last = edge.segments.last else {
                return ChainEndFlags()
            }
            return ChainEndFlags(
                start: candidate.start && isFree(first.start, outward: -first.direction.unitVector),
                end: candidate.end && isFree(last.end, outward: last.direction.unitVector)
            )
        }
    }
}
