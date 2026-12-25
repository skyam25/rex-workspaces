// A private pipe, no network, files, or model downloads. Use only the English
// sentence model already available to Apple's Natural Language framework.
import Foundation
import NaturalLanguage

guard let model = NLEmbedding.sentenceEmbedding(for: .english) else { exit(1) }
let raw = FileHandle.standardInput.readDataToEndOfFile()
let batch = try JSONDecoder().decode([[String]].self, from: raw)
let vectors = batch.map { sentences -> [Double] in
    var sum = [Double](repeating: 0, count: model.dimension)
    for sentence in sentences {
        guard let vector = model.vector(for: sentence) else { continue }
        let norm = sqrt(vector.reduce(0.0) { $0 + $1 * $1 })
        if norm > 0 {
            for i in sum.indices { sum[i] += vector[i] / norm }
        }
    }
    let length = sqrt(sum.reduce(0.0) { $0 + $1 * $1 })
    return length > 0 ? sum.map { $0 / length } : []
}
FileHandle.standardOutput.write(try JSONEncoder().encode(vectors))
